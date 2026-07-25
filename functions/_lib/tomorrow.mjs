const codeMap = {
  1000:0, 1100:1, 1101:2, 1102:3, 1001:3,
  2000:45, 2100:45, 4000:51, 4001:63, 4200:61, 4201:65,
  5000:73, 5001:71, 5100:71, 5101:75,
  6000:56, 6001:66, 6200:66, 6201:67,
  7000:77, 7101:77, 7102:77, 8000:95
};

export const tomorrowCodeToWmo = code => codeMap[code] ?? 3;
const mpsToKmh = value => Number.isFinite(+value) ? +value * 3.6 : 0;

const timeline = (raw, step) =>
  (raw?.data?.timelines || []).find(x => x.timestep === step)?.intervals || [];

export function normalizeTomorrow(raw, supplement, now = Date.now()) {
  const currentLine = timeline(raw, "current");
  const quarter = timeline(raw, "15m");
  const hours = timeline(raw, "1h");
  const current = currentLine[0] || quarter.reduce((best, item) =>
    Math.abs(Date.parse(item.startTime) - now) < Math.abs(Date.parse(best.startTime) - now)
      ? item : best, quarter[0]);
  if (!current?.values || !hours.length) throw new Error("tomorrow_bad_payload");

  const sv = supplement.current || {};
  const v = current.values;
  const weatherCode = tomorrowCodeToWmo(v.weatherCode);
  const out = structuredClone(supplement);
  out.source = "tomorrow";
  out.current = {
    ...sv,
    time: current.startTime,
    temperature_2m: v.temperature,
    relative_humidity_2m: Math.round(v.humidity ?? sv.relative_humidity_2m ?? 0),
    apparent_temperature: v.temperatureApparent,
    precipitation: v.precipitationIntensity ?? 0,
    weather_code: weatherCode,
    cloud_cover: Math.round(v.cloudCover ?? sv.cloud_cover ?? 0),
    // Tomorrow.io 的 metric 风速单位是 m/s；页面内部统一使用 km/h。
    wind_speed_10m: mpsToKmh(v.windSpeed),
    wind_gusts_10m: mpsToKmh(v.windGust ?? v.windSpeed),
    uv_index: v.uvIndex ?? sv.uv_index ?? 0,
    dew_point_2m: v.dewPoint ?? sv.dew_point_2m,
    shortwave_radiation: v.solarGHI ?? sv.shortwave_radiation ?? 0,
    evapotranspiration: v.evapotranspiration ?? 0
  };

  const hourly = {
    time: [], precipitation: [], precipitation_probability: [], weather_code: [],
    soil_moisture_0_to_1cm: [], temperature_2m: [], apparent_temperature: [],
    relative_humidity_2m: [], dew_point_2m: [], evapotranspiration: [],
    cloud_cover: [], shortwave_radiation: [], uv_index: [],
    wind_speed_10m: [], wind_gusts_10m: []
  };
  const sourceHours = supplement.hourly || {};
  for (const item of hours) {
    const x = item.values || {};
    // 两个来源都按目标地点本地时间返回；按本地小时匹配，避免边缘运行时
    // 把不含时区的补充时间误当成 UTC。
    const hourKey = item.startTime.slice(0, 13);
    const si = (sourceHours.time || []).findIndex(t => t.slice(0, 13) === hourKey);
    hourly.time.push(item.startTime);
    hourly.precipitation.push(x.precipitationIntensity ?? 0);
    hourly.precipitation_probability.push(Math.round(x.precipitationProbability ?? 0));
    hourly.weather_code.push(tomorrowCodeToWmo(x.weatherCode));
    hourly.soil_moisture_0_to_1cm.push(sourceHours.soil_moisture_0_to_1cm?.[si] ?? null);
    hourly.temperature_2m.push(x.temperature);
    hourly.apparent_temperature.push(x.temperatureApparent);
    hourly.relative_humidity_2m.push(Math.round(x.humidity ?? sourceHours.relative_humidity_2m?.[si] ?? 0));
    hourly.dew_point_2m.push(x.dewPoint ?? sourceHours.dew_point_2m?.[si] ?? null);
    hourly.evapotranspiration.push(x.evapotranspiration ?? sourceHours.evapotranspiration?.[si] ?? 0);
    hourly.cloud_cover.push(Math.round(x.cloudCover ?? 0));
    hourly.shortwave_radiation.push(x.solarGHI ?? sourceHours.shortwave_radiation?.[si] ?? 0);
    hourly.uv_index.push(x.uvIndex ?? sourceHours.uv_index?.[si] ?? 0);
    hourly.wind_speed_10m.push(mpsToKmh(x.windSpeed));
    hourly.wind_gusts_10m.push(mpsToKmh(x.windGust ?? x.windSpeed));
  }
  out.hourly = hourly;
  out.rain_observation = {
    kind: "minute-weather",
    current_intensity: v.precipitationIntensity ?? 0,
    samples: quarter
      .filter(x => Date.parse(x.startTime) <= now)
      .map(x => ({
        time: x.startTime,
        intensity: x.values?.precipitationIntensity ?? 0
      }))
  };
  return out;
}
