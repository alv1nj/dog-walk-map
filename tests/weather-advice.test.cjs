const test = require("node:test");
const assert = require("node:assert/strict");
const {
  outdoorComfort, clothingAdvice, radarPixelSignal, meaningfulRainRate, surfaceDryness
} = require("../weather-advice.js");

const sunnyMelbourne = {
  temperature_2m: 11.3,
  apparent_temperature: 6.7,
  weather_code: 0,
  is_day: 1,
  precipitation: 0,
  cloud_cover: 10,
  shortwave_radiation: 390,
  wind_speed_10m: 18.4,
  wind_gusts_10m: 45
};

test("晴朗冬日下午不会因模型体感偏低而建议厚棉衣", () => {
  const result = clothingAdvice({
    current: sunnyMelbourne,
    profile: {size:"small", coat:"long", age:"puppy"},
    dogName: "小狗"
  });
  assert.equal(Math.round(result.comfort.value), 13);
  assert.match(result.title, /不用穿厚棉衣/);
  assert.doesNotMatch(result.title, /速去速回|厚保暖衣/);
  assert.match(result.why, /晴晒/);
});

test("同样气温在无日照时会给怕冷小狗更保守的薄层建议", () => {
  const result = clothingAdvice({
    current: {...sunnyMelbourne, is_day:0, weather_code:3, cloud_cover:100, shortwave_radiation:0},
    profile: {size:"small", coat:"short", age:"senior"},
    dogName: "小狗"
  });
  assert.ok(result.comfort.value < 12);
  assert.match(result.title, /薄衣服|保暖外套/);
});

test("接近冰点时才进入厚保暖衣和缩短散步建议", () => {
  const result = clothingAdvice({
    current: {temperature_2m:-1, apparent_temperature:-5, weather_code:3, is_day:0},
    dogName: "小狗"
  });
  assert.match(result.title, /厚保暖衣/);
  assert.match(result.why, /缩短散步时间/);
});

test("降雨时优先给雨衣建议并根据冷暖决定内层", () => {
  const result = clothingAdvice({
    current: {...sunnyMelbourne, weather_code:61, precipitation:0.5, shortwave_radiation:40},
    rainy: true,
    dogName: "小狗"
  });
  assert.match(result.title, /雨衣/);
  assert.doesNotMatch(result.title, /厚棉衣/);
});

test("高温时明确不穿衣并提示补水与路面温度", () => {
  const result = clothingAdvice({
    current: {temperature_2m:30, apparent_temperature:31, weather_code:0, is_day:1, shortwave_radiation:700},
    dogName: "小狗"
  });
  assert.match(result.title, /别穿衣服/);
  assert.match(result.why, /补水/);
});

test("雷达判断忽略单个弱噪点，但接受连续或强回波", () => {
  const weakNoise = new Uint8ClampedArray(5 * 5 * 4);
  weakNoise[3] = 100;
  assert.equal(radarPixelSignal(weakNoise).wet, false);

  const nearbyEcho = new Uint8ClampedArray(5 * 5 * 4);
  nearbyEcho[3] = 110;
  nearbyEcho[7] = 105;
  assert.equal(radarPixelSignal(nearbyEcho).wet, true);

  const strongEcho = new Uint8ClampedArray(5 * 5 * 4);
  strongEcho[3] = 180;
  assert.equal(radarPixelSignal(strongEcho).wet, true);
});

test("痕量模型降水不会单独触发已下雨提示", () => {
  assert.equal(meaningfulRainRate(0), false);
  assert.equal(meaningfulRainRate(.03), false);
  assert.equal(meaningfulRainRate(.1), true);
});

test("强日照和风可让雨后路面先干，草坪仍可能潮湿", () => {
  const out = surfaceDryness({
    current:{
      time:"2026-07-25T13:00:00+10:00", is_day:1,
      temperature_2m:18, dew_point_2m:7, relative_humidity_2m:42,
      wind_speed_10m:25, shortwave_radiation:650, evapotranspiration:.18,
      weather_code:0
    },
    hoursSinceRain:2, rainPast6:.5, rainPast12:.5, soilMoisture:.3
  });
  assert.equal(out.road.level, 0);
  assert.ok(out.grass.level >= 1);
});

test("无雨的清晨也可能出现路面薄露和明显草露", () => {
  const out = surfaceDryness({
    current:{
      time:"2026-07-25T07:00:00+10:00", is_day:1,
      temperature_2m:8, dew_point_2m:7.4, relative_humidity_2m:96,
      wind_speed_10m:3, shortwave_radiation:40, evapotranspiration:0,
      weather_code:0
    },
    hoursSinceRain:99, rainPast6:0, rainPast12:0, soilMoisture:.28
  });
  assert.equal(out.road.level, 1);
  assert.equal(out.grass.level, 2);
  assert.match(out.grass.reason, /晨露/);
});

test("土壤含水只拖慢草坪，不把无雨路面误判为湿", () => {
  const out = surfaceDryness({
    current:{
      time:"2026-07-25T14:00:00+10:00", is_day:1,
      temperature_2m:17, dew_point_2m:9, relative_humidity_2m:55,
      wind_speed_10m:12, shortwave_radiation:350, evapotranspiration:.07,
      weather_code:1
    },
    hoursSinceRain:99, rainPast6:0, rainPast12:0, soilMoisture:.4
  });
  assert.equal(out.road.level, 0);
  assert.equal(out.grass.level, 1);
  assert.match(out.grass.reason, /土壤/);
});

test("墨尔本当前冬日下午样本区分微潮路面和湿草坪", () => {
  const out = surfaceDryness({
    current:{
      time:"2026-07-25T13:05:00+10:00", is_day:1,
      temperature_2m:14.17, dew_point_2m:10.7, relative_humidity_2m:80,
      wind_speed_10m:11.52, shortwave_radiation:273, evapotranspiration:.037,
      weather_code:1
    },
    hoursSinceRain:2.26, rainPast6:.015, rainPast12:.015,
    soilMoisture:.358, hoursSinceFog:1.09
  });
  assert.equal(out.road.level, 1);
  assert.equal(out.grass.level, 2);
  assert.match(out.road.reason, /雨后又遇雾气/);
  assert.match(out.grass.reason, /雨后又遇雾气/);
  assert.match(out.grass.reason, /草叶和表层土壤还没全干/);
});

test("近期有雨时草坪原因优先解释雨后未干，而不是只说晨露或雾", () => {
  const out = surfaceDryness({
    current:{
      time:"2026-07-25T11:00:00+10:00", is_day:1,
      temperature_2m:13, dew_point_2m:11, relative_humidity_2m:85,
      wind_speed_10m:8, shortwave_radiation:120, evapotranspiration:.02,
      weather_code:1
    },
    hoursSinceRain:2, rainPast6:.2, rainPast12:.2,
    soilMoisture:.35, hoursSinceDew:1
  });
  assert.ok(out.grass.level >= 1);
  assert.match(out.grass.reason, /^雨后/);
  assert.doesNotMatch(out.grass.reason, /^晨露/);
});
