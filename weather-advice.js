(function(root, factory){
  const api = factory();
  if(typeof module === "object" && module.exports) module.exports = api;
  else root.LGBWeatherAdvice = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(){
  "use strict";

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const num = (v, fallback=0) =>
    v === null || v === undefined || v === "" ? fallback :
    (Number.isFinite(+v) ? +v : fallback);

  // 模型偶尔会把 0.01–0.05 mm/h 的数值作为降水强度返回；这类痕量
  // 信号不应单独触发“过去下过雨”的提示。雷达的可信回波仍可独立覆盖它。
  const TRACE_RAIN_RATE = 0.1;
  const meaningfulRainRate = value => num(value) >= TRACE_RAIN_RATE;

  // 把天气模型的气温/体感，与狗狗实际散步会遇到的日照、风口和潮湿分开处理。
  // 这不是另一份“气温”，而是用于穿衣建议的环境舒适度。
  function outdoorComfort(c={}){
    const air = num(c.temperature_2m);
    const apparent = num(c.apparent_temperature, air);
    const code = num(c.weather_code, 99);
    const isDay = num(c.is_day) === 1;
    const rain = num(c.precipitation);
    const radiation = num(c.shortwave_radiation);
    const cloud = num(c.cloud_cover, code <= 1 ? 10 : 70);
    const sunny = isDay && code <= 1 && cloud <= 45 && rain <= 0.05;

    // 阳光落在毛发上会让散步环境明显暖于阴处；阴天只保留很小的日照修正。
    const solarBonus = sunny
      ? clamp((radiation - 80) / 90, 0, 4)
      : (isDay && code <= 2 ? clamp((radiation - 150) / 180, 0, 1.5) : 0);
    const wetPenalty = rain > 0.1 ? 1.5 : 0;
    const value = air * 0.7 + apparent * 0.3 + solarBonus - wetPenalty;

    return {
      value: Math.round(value * 10) / 10,
      air, apparent, sunny,
      solarBonus: Math.round(solarBonus * 10) / 10,
      radiation, cloud
    };
  }

  function profileSensitivity(p){
    if(!p) return 0;
    const score =
      ({small:1.5, medium:0, large:-0.5}[p.size] ?? 0) +
      ({short:2, long:0, double:-2.5}[p.coat] ?? 0) +
      ({puppy:1, adult:0, senior:1.5}[p.age] ?? 0);
    return clamp(score, -3, 4);
  }

  // RainViewer Universal Blue：无回波像素完全透明，弱回波随 dBZ 增强而提高 alpha。
  // 取住址中心约 5×5 像素范围，要求至少两个可信像素，避免把孤立噪点当成下雨。
  function radarPixelSignal(rgba){
    let echoes = 0, strong = 0, maxAlpha = 0;
    for(let i=3;i<(rgba?.length||0);i+=4){
      const a = rgba[i];
      maxAlpha = Math.max(maxAlpha, a);
      if(a >= 96) echoes++;
      if(a >= 160) strong++;
    }
    return {
      wet: strong >= 1 || echoes >= 2,
      echoes, strong, maxAlpha
    };
  }

  function surfaceDryingPotential(c={}){
    const temperature = num(c.temperature_2m);
    const dewPoint = num(c.dew_point_2m, temperature);
    const humidity = num(c.relative_humidity_2m, 100);
    const wind = num(c.wind_speed_10m);
    const radiation = num(c.shortwave_radiation);
    const evapotranspiration = num(c.evapotranspiration);
    const daylight = num(c.is_day) === 1;
    const dewSpread = Math.max(0, temperature - dewPoint);
    const solar = daylight ? clamp(radiation / 500, 0, 1.4) : 0;
    const breeze = clamp((wind - 3) / 22, 0, 1.2);
    const dryAir = clamp(Math.max(dewSpread / 8, (100 - humidity) / 45), 0, 1.3);
    const et = clamp(evapotranspiration / 0.12, 0, 1.5);

    // 柏油/铺装路面薄水膜排走后，日晒升温和风更快起效；
    // 草坪以参考草面蒸散为主，并保留草叶边界层与土壤滞水的影响。
    return {
      road: clamp(.45*solar + .25*breeze + .20*dryAir + .35*et, 0, 2),
      grass: clamp(.25*solar + .18*breeze + .17*dryAir + .50*et, 0, 1.7),
      dewSpread, solar, breeze, dryAir, evapotranspiration
    };
  }

  function surfaceDryness({
    current={}, rainNow=false, hoursSinceRain=99,
    rainPast6=0, rainPast12=0, soilMoisture=null,
    fogRecent=false, hoursSinceFog=99, hoursSinceDew=99
  }={}){
    const dry = surfaceDryingPotential(current);
    const hsr = Math.max(0, num(hoursSinceRain, 99));
    const hsf = fogRecent && hoursSinceFog===99 ? 1 : Math.max(0, num(hoursSinceFog, 99));
    const hsd = Math.max(0, num(hoursSinceDew, 99));
    const rain6 = Math.max(0, num(rainPast6));
    const rain12 = Math.max(rain6, num(rainPast12));
    const soil = soilMoisture === null || soilMoisture === undefined
      ? null : num(soilMoisture);
    const hour = current.time ? new Date(current.time).getHours() : 12;
    const nightOrMorning = num(current.is_day) === 0 || hour < 10;
    const humidity = num(current.relative_humidity_2m);
    const wind = num(current.wind_speed_10m);
    const fogNow = [45,48].includes(num(current.weather_code, -1));
    const dewLikely = nightOrMorning && humidity >= 88 &&
      dry.dewSpread <= 2.5 && wind <= 10;
    const heavyDew = nightOrMorning && humidity >= 94 &&
      dry.dewSpread <= 1.2 && wind <= 7;

    const roadRecency = hsr<.5?82:hsr<1?68:hsr<2?54:hsr<4?39:hsr<6?25:hsr<10?12:0;
    const grassRecency = hsr<1?90:hsr<2?78:hsr<4?66:hsr<6?53:hsr<10?39:hsr<14?25:0;
    const rainLoadRoad = Math.min(30, rain6*10 + Math.max(0,rain12-rain6)*3);
    const rainLoadGrass = Math.min(36, rain6*14 + Math.max(0,rain12-rain6)*5);

    const roadRainScore = roadRecency + rainLoadRoad;
    const grassRainScore = grassRecency + rainLoadGrass;
    let roadScore = rainNow ? 100 : roadRainScore > 0
      ? roadRainScore - dry.road*Math.min(hsr,6)*12 : 0;
    let grassScore = rainNow ? 100 : grassRainScore > 0
      ? grassRainScore - dry.grass*Math.min(hsr,8)*12 : 0;

    if(!rainNow){
      if(fogNow) roadScore += 42;
      else if(hsf<=3) roadScore += Math.max(0, 14-hsf*4-dry.road*hsf*8);
      if(heavyDew) roadScore += 38;
      else if(dewLikely) roadScore += 30;
      else if(hsd<=4) roadScore += Math.max(0, 24-hsd*5-dry.road*hsd*8);

      if(fogNow) grassScore += 68;
      else if(hsf<=3) grassScore += Math.max(0, 44-hsf*6-dry.grass*hsf*8);
      if(heavyDew) grassScore += 70;
      else if(dewLikely) grassScore += 56;
      else if(hsd<=6) grassScore += Math.max(0, 48-hsd*6-dry.grass*hsd*8);
      if(soil!==null){
        if(soil>=.38) grassScore += 50;
        else if(soil>=.32) grassScore += 30;
        else if(soil>=.27) grassScore += 12;
      }
    }

    roadScore = clamp(roadScore, 0, 100);
    grassScore = clamp(grassScore, 0, 100);
    const roadLevel = roadScore>=62 ? 2 : roadScore>=28 ? 1 : 0;
    const grassLevel = grassScore>=62 ? 2 : grassScore>=30 ? 1 : 0;
    const dryingNow = dry.solar>=.55 || dry.breeze>=.65 || dry.evapotranspiration>=.08;

    let roadReason = "暂时没有明显积水因素";
    if(rainNow) roadReason = "正在下雨";
    else if(roadLevel>0 && hsr<=1) roadReason = "雨刚停，薄水膜还没退";
    else if(roadLevel>0 && hsr<3 && (fogNow || hsf<=3))
      roadReason = "雨后又遇雾气，阴处还没全干";
    else if(roadLevel>0 && hsr<3) roadReason = "雨后薄水膜还没完全干";
    else if(roadLevel>0 && fogNow) roadReason = "雾气让路面返潮";
    else if(roadLevel>0 && hsf<=3) roadReason = "刚散的雾让阴处仍有点潮";
    else if(roadLevel>0 && (heavyDew || dewLikely || hsd<=4)) roadReason = "清晨可能有一层薄露";
    else if(roadLevel>0 && hsr<12) roadReason = "雨后仍在慢慢风干";
    else if(roadLevel===0 && hsr<12 && dryingNow) roadReason = "日照和风已帮助风干";

    let grassReason = "暂时没有明显留水因素";
    if(rainNow) grassReason = "雨水会留在草叶和土里";
    else if(grassLevel>0 && hsr<3 && (fogNow || hsf<=3))
      grassReason = "雨后又遇雾气，草叶和表层土壤还没全干";
    else if(grassLevel>0 && hsr<3)
      grassReason = "雨后草叶和表层土壤还没全干";
    else if(fogNow) grassReason = "雾滴容易挂在草叶上";
    else if(hsf<=3) grassReason = "刚散的雾仍会挂在草叶上";
    else if(heavyDew || dewLikely || hsd<=6) grassReason = "晨露会比路面留得更久";
    else if(soil!==null && soil>=.32) grassReason = "表层土壤仍含较多水分";
    else if(grassLevel>0 && hsr<14) grassReason = "草叶和土壤仍在排水";
    else if(grassLevel===0 && dryingNow) grassReason = "日照、风和蒸散正帮助变干";

    return {
      road:{level:roadLevel, score:Math.round(roadScore), reason:roadReason},
      grass:{level:grassLevel, score:Math.round(grassScore), reason:grassReason},
      factors:{...dry, dewLikely, heavyDew, fogNow}
    };
  }

  function clothingAdvice({current={}, rainy=false, profile=null, dogName="狗狗"}={}){
    const env = outdoorComfort(current);
    const feel = env.value;
    const sensitivity = profileSensitivity(profile);
    const wind = num(current.wind_speed_10m);
    const gust = num(current.wind_gusts_10m);
    const breezy = wind >= 18 || gust >= 40;
    const veryWindy = wind >= 28 || gust >= 55;
    const sensitive = sensitivity >= 2;
    let dog = "🐶", title = "", why = "";

    if(feel >= 27 || env.air >= 29){
      dog = "🥵";
      title = `太热啦，${dogName}别穿衣服！`;
      why = "选阴凉路线、随时补水，并先用手背测试路面温度。";
    }else if(feel >= 16){
      dog = "🐕";
      title = `${dogName}不用穿衣服，轻装出发！`;
      why = "当前环境舒适，正常散步即可。";
    }else if(feel >= 12){
      dog = env.sunny ? "☀️" : "🐕";
      title = sensitive
        ? `${env.sunny ? "大晴天，" : ""}${dogName}不用穿厚棉衣`
        : `${dogName}不用穿衣服，轻装出发！`;
      why = sensitive
        ? "怕冷的小狗可带一件薄背心备用，先观察状态，不需要按严寒天气处理。"
        : "体感温和，正常活动会继续产热。";
    }else if(feel >= 8){
      dog = sensitive ? "👕" : "🐕";
      title = sensitive ? `给${dogName}穿件薄衣服` : `${dogName}薄衣可选，不必穿厚`;
      why = sensitive
        ? "小型、短毛、幼犬或老年犬更容易觉得凉，一件薄层就够了。"
        : "稍微有点凉，活动量正常的狗狗通常不需要厚衣。";
    }else if(feel >= 4){
      dog = "🧥";
      title = sensitive ? `建议给${dogName}穿保暖外套` : `给${dogName}穿件薄保暖衣`;
      why = "天气偏冷，衣服保持干燥，并留意发抖、夹尾或不愿继续走。";
    }else{
      dog = "🧣";
      title = `给${dogName}穿厚保暖衣`;
      why = feel <= 0 || env.apparent <= -3
        ? "接近或低于冰点，缩短散步时间；出现发抖、抬脚或动作迟缓就立即回家。"
        : "天气很冷，选择较短路线，并持续观察狗狗是否不舒服。";
    }

    if(rainy){
      dog = "☔";
      title = `建议给${dogName}穿轻便雨衣`;
      why = feel < 8
        ? "雨衣里面加一层薄保暖衣，重点是保持毛发干燥，回家及时擦干。"
        : "重点是防水和回家擦干，不必因为下雨就穿很厚。";
    }else if(env.sunny && env.solarBonus >= 2){
      why += ` 晴晒让散步环境比阴处暖约 ${Math.round(env.solarBonus)}°。`;
    }

    if(!rainy && breezy){
      why += veryWindy
        ? " 持续风或阵风较强，优先走有遮挡的路线。"
        : " 空旷风口会更凉，尽量走背风路线。";
    }
    if(profile && sensitivity !== 0) why += `（已按${dogName}的小档案调整）`;

    return {dog, title, why, comfort:env, sensitivity};
  }

  return {
    outdoorComfort, profileSensitivity, clothingAdvice, radarPixelSignal,
    meaningfulRainRate,
    surfaceDryingPotential, surfaceDryness
  };
});
