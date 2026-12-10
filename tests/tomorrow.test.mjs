import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTomorrow, tomorrowCodeToWmo } from "../functions/_lib/tomorrow.mjs";
import { normalizeBom } from "../functions/_lib/bom.mjs";

test("Tomorrow.io condition codes map to the existing UI", () => {
  assert.equal(tomorrowCodeToWmo(1000), 0);
  assert.equal(tomorrowCodeToWmo(4001), 63);
  assert.equal(tomorrowCodeToWmo(8000), 95);
});

test("Tomorrow.io minute history and current intensity are preserved", () => {
  const raw = { data: { timelines: [
    { timestep:"current", intervals:[{ startTime:"2026-07-25T02:00:00Z", values:{
      temperature:12, temperatureApparent:10, humidity:80, dewPoint:9,
      windSpeed:8, windGust:14, cloudCover:70, uvIndex:0, weatherCode:1102,
      precipitationIntensity:0, precipitationProbability:10, evapotranspiration:.04
    }}]},
    { timestep:"15m", intervals:[
      { startTime:"2026-07-25T01:45:00Z", values:{precipitationIntensity:.4} }
    ]},
    { timestep:"1h", intervals:[{ startTime:"2026-07-25T12:00:00+10:00", values:{
      temperature:12, temperatureApparent:10, humidity:81, dewPoint:9,
      windSpeed:8, weatherCode:1102, evapotranspiration:.03,
      precipitationIntensity:0, precipitationProbability:10
    }}]}
  ]}};
  const supplement = {
    current:{is_day:0, shortwave_radiation:0},
    hourly:{
      time:["2026-07-25T12:00"], shortwave_radiation:[180],
      soil_moisture_0_to_1cm:[.33]
    },
    daily:{time:[],sunrise:[],sunset:[]}
  };
  const out = normalizeTomorrow(raw, supplement, Date.parse("2026-07-25T02:00:00Z"));
  assert.equal(out.source, "tomorrow");
  assert.equal(out.current.weather_code, 3);
  assert.equal(out.current.wind_speed_10m, 28.8);
  assert.equal(out.current.wind_gusts_10m, 50.4);
  assert.equal(out.current.evapotranspiration, .04);
  assert.equal(out.hourly.shortwave_radiation[0], 180);
  assert.equal(out.hourly.soil_moisture_0_to_1cm[0], .33);
  assert.equal(out.hourly.wind_speed_10m[0], 28.8);
  assert.equal(out.rain_observation.samples[0].intensity, .4);
});

test("BOM Parramatta North observation is normalized as a local cross-check", () => {
  const out = normalizeBom({observations:{data:[{
    local_date_time_full:"20261210090000",
    rain_trace:"0.2"
  }]}});
  assert.equal(out.kind, "bom-station");
  assert.equal(out.station_id, "066124");
  assert.equal(out.station, "Parramatta North (Masons Drive)");
  assert.equal(out.rain_since_9am, .2);
  assert.equal(out.rain_since_9am_wet, true);
});
