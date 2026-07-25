const enc = new TextEncoder();

const b64url = bytes => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const json64 = value => b64url(enc.encode(JSON.stringify(value)));

export async function createWeatherKitToken(env, now = Date.now()) {
  const team = env.WEATHERKIT_TEAM_ID;
  const service = env.WEATHERKIT_SERVICE_ID;
  const keyId = env.WEATHERKIT_KEY_ID;
  const pem = env.WEATHERKIT_PRIVATE_KEY;
  if (![team, service, keyId, pem].every(Boolean)) throw new Error("weatherkit_not_configured");

  const seconds = Math.floor(now / 1000);
  const head = json64({ alg: "ES256", kid: keyId, id: `${team}.${service}` });
  const body = json64({ iss: team, iat: seconds - 30, exp: seconds + 300, sub: service });
  const signingInput = `${head}.${body}`;
  const der = Uint8Array.from(
    atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s/g, "")),
    c => c.charCodeAt(0)
  );
  const key = await crypto.subtle.importKey(
    "pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, key, enc.encode(signingInput)
  );
  return `${signingInput}.${b64url(new Uint8Array(signature))}`;
}

const codeMap = {
  Clear: 0, MostlyClear: 1, PartlyCloudy: 2, MostlyCloudy: 3, Cloudy: 3,
  Breezy: 2, Windy: 2, Foggy: 45, Haze: 45, Smoky: 45, BlowingDust: 45,
  Drizzle: 51, SunShowers: 80, Rain: 63, HeavyRain: 65,
  FreezingDrizzle: 56, FreezingRain: 66, Flurries: 71, SunFlurries: 71,
  Snow: 73, HeavySnow: 75, BlowingSnow: 75, Blizzard: 75,
  Sleet: 77, WintryMix: 77, Hail: 96,
  IsolatedThunderstorms: 95, ScatteredThunderstorms: 95,
  Thunderstorms: 95, StrongStorms: 99
};

export const appleCodeToWmo = code => codeMap[code] ?? 3;

const solarEstimate = (daylight, code, cloud) => {
  if (!daylight) return 0;
  if (code <= 1 && cloud <= 45) return 320;
  if (code <= 2) return 170;
  return 60;
};

export function normalizeWeatherKit(raw, history = [], attribution = {}) {
  const c = raw.currentWeather || {};
  const hours = raw.forecastHourly?.hours || [];
  const days = raw.forecastDaily?.days || [];
  const wmo = appleCodeToWmo(c.conditionCode);
  const cloud = Math.round((c.cloudCover ?? 0) * 100);
  const current = {
    time: c.asOf || c.metadata?.readTime || new Date().toISOString(),
    temperature_2m: c.temperature,
    relative_humidity_2m: Math.round((c.humidity ?? 0) * 100),
    apparent_temperature: c.temperatureApparent,
    is_day: c.daylight ? 1 : 0,
    precipitation: c.precipitationIntensity ?? 0,
    weather_code: wmo,
    cloud_cover: cloud,
    shortwave_radiation: solarEstimate(c.daylight, wmo, cloud),
    wind_speed_10m: c.windSpeed ?? 0,
    wind_gusts_10m: c.windGust ?? c.windSpeed ?? 0,
    uv_index: c.uvIndex ?? 0,
    dew_point_2m: c.temperatureDewPoint
  };
  const hourly = {
    time: [], precipitation: [], precipitation_probability: [], weather_code: [],
    soil_moisture_0_to_1cm: [], temperature_2m: [], apparent_temperature: [],
    cloud_cover: [], shortwave_radiation: [], uv_index: [],
    wind_speed_10m: [], wind_gusts_10m: []
  };
  for (const h of hours) {
    const hc = appleCodeToWmo(h.conditionCode);
    const hcloud = Math.round((h.cloudCover ?? 0) * 100);
    hourly.time.push(h.forecastStart);
    hourly.precipitation.push(h.precipitationAmount ?? 0);
    hourly.precipitation_probability.push(Math.round((h.precipitationChance ?? 0) * 100));
    hourly.weather_code.push(hc);
    hourly.soil_moisture_0_to_1cm.push(null);
    hourly.temperature_2m.push(h.temperature);
    hourly.apparent_temperature.push(h.temperatureApparent);
    hourly.cloud_cover.push(hcloud);
    hourly.shortwave_radiation.push(solarEstimate(h.daylight, hc, hcloud));
    hourly.uv_index.push(h.uvIndex ?? 0);
    hourly.wind_speed_10m.push(h.windSpeed ?? 0);
    hourly.wind_gusts_10m.push(h.windGust ?? h.windSpeed ?? 0);
  }
  const samples = history
    .map(x => ({
      time: x.asOf || x.metadata?.readTime,
      intensity: x.precipitationIntensity ?? 0,
      conditionCode: x.conditionCode
    }))
    .filter(x => x.time)
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));

  return {
    source: "apple-weather",
    source_label: "Apple Weather",
    source_legal_url: c.metadata?.attributionURL || "https://weatherkit.apple.com/legal-attribution.html",
    source_logo_url: attribution["logoLight@2x"]
      ? `https://weatherkit.apple.com${attribution["logoLight@2x"]}`
      : null,
    current,
    hourly,
    daily: {
      time: days.map(d => d.forecastStart?.slice(0, 10)),
      sunrise: days.map(d => d.sunrise),
      sunset: days.map(d => d.sunset)
    },
    rain_observation: {
      kind: "apple-current-history",
      current_intensity: c.precipitationIntensity ?? 0,
      samples
    }
  };
}
