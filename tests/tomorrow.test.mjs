import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTomorrow, tomorrowCodeToWmo } from "../functions/_lib/tomorrow.mjs";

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
      precipitationIntensity:0, precipitationProbability:10
    }}]},
    { timestep:"15m", intervals:[
      { startTime:"2026-07-25T01:45:00Z", values:{precipitationIntensity:.4} }
    ]},
    { timestep:"1h", intervals:[{ startTime:"2026-07-25T02:00:00Z", values:{
      temperature:12, temperatureApparent:10, windSpeed:8, weatherCode:1102,
      precipitationIntensity:0, precipitationProbability:10
    }}]}
  ]}};
  const supplement = {
    current:{is_day:0, shortwave_radiation:0},
    hourly:{time:["2026-07-25T02:00:00Z"], shortwave_radiation:[0]},
    daily:{time:[],sunrise:[],sunset:[]}
  };
  const out = normalizeTomorrow(raw, supplement, Date.parse("2026-07-25T02:00:00Z"));
  assert.equal(out.source, "tomorrow");
  assert.equal(out.current.weather_code, 3);
  assert.equal(out.rain_observation.samples[0].intensity, .4);
});
