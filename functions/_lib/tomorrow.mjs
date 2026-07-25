const codeMap = {
  1000:0, 1100:1, 1101:2, 1102:3, 1001:3,
  2000:45, 2100:45, 4000:51, 4001:63, 4200:61, 4201:65,
  5000:73, 5001:71, 5100:71, 5101:75,
  6000:56, 6001:66, 6200:66, 6201:67,
  7000:77, 7101:77, 7102:77, 8000:95
};

export const tomorrowCodeToWmo = code => codeMap[code] ?? 3;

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
    wind_speed_10m: v.windSpeed ?? 0,
    wind_gusts_10m: v.windGust ?? v.windSpeed ?? 0,
    uv_index: v.uvIndex ?? sv.uv_index ?? 0,
    dew_point_2m: v.dewPoint ?? sv.dew_point_2m
  };

  const hourly = {
    time: [], precipitation: [], precipitation_probability: [], weather_code: [],
    soil_moisture_0_to_1cm: [], temperature_2m: [], apparent_temperature: [],
    cloud_cover: [], shortwave_radiation: [], uv_index: [],
    wind_speed_10m: [], wind_gusts_10m: []
  };
  const sourceHours = supplement.hourly || {};
  for (const item of hours) {
    const x = item.values || {};
    const si = (sourceHours.time || []).findIndex(t =>
      Math.abs(Date.parse(t) - Date.parse(item.startTime)) < 31 * 60000);
    hourly.time.push(item.startTime);
    hourly.precipitation.push(x.precipitationIntensity ?? 0);
    hourly.precipitation_probability.push(Math.round(x.precipitationProbability ?? 0));
    hourly.weather_code.push(tomorrowCodeToWmo(x.weatherCode));
    hourly.soil_moisture_0_to_1cm.push(sourceHours.soil_moisture_0_to_1cm?.[si] ?? null);
    hourly.temperature_2m.push(x.temperature);
    hourly.apparent_temperature.push(x.temperatureApparent);
    hourly.cloud_cover.push(Math.round(x.cloudCover ?? 0));
    hourly.shortwave_radiation.push(sourceHours.shortwave_radiation?.[si] ?? 0);
    hourly.uv_index.push(x.uvIndex ?? sourceHours.uv_index?.[si] ?? 0);
    hourly.wind_speed_10m.push(x.windSpeed ?? 0);
    hourly.wind_gusts_10m.push(x.windGust ?? x.windSpeed ?? 0);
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
