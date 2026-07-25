import test from "node:test";
import assert from "node:assert/strict";
import { appleCodeToWmo, normalizeWeatherKit } from "../functions/_lib/weatherkit.mjs";

test("Apple condition codes map to the existing weather UI", () => {
  assert.equal(appleCodeToWmo("Clear"), 0);
  assert.equal(appleCodeToWmo("Rain"), 63);
  assert.equal(appleCodeToWmo("StrongStorms"), 99);
});

test("normalizer preserves current intensity and 3-hour observation samples", () => {
  const raw = {
    currentWeather: {
      asOf: "2026-07-25T02:00:00Z",
      temperature: 12,
      temperatureApparent: 10,
      temperatureDewPoint: 9,
      humidity: 0.8,
      cloudCover: 0.7,
      daylight: false,
      conditionCode: "MostlyCloudy",
      precipitationIntensity: 0,
      windSpeed: 8,
      windGust: 14,
      uvIndex: 0,
      metadata: { attributionURL: "https://weatherkit.apple.com/legal" }
    },
    forecastHourly: { hours: [] },
    forecastDaily: { days: [] }
  };
  const result = normalizeWeatherKit(raw, [{
    asOf: "2026-07-25T01:45:00Z",
    precipitationIntensity: 0.4,
    conditionCode: "Rain"
  }]);
  assert.equal(result.source, "apple-weather");
  assert.equal(result.current.precipitation, 0);
  assert.equal(result.rain_observation.samples[0].intensity, 0.4);
  assert.equal(result.source_legal_url, "https://weatherkit.apple.com/legal");
});
