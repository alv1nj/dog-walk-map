import { normalizeTomorrow } from "../_lib/tomorrow.mjs";
import { BOM_PARRAMATTA_URL, normalizeBom } from "../_lib/bom.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": status === 200 ? "public, max-age=300" : "no-store"
  }
});

const validNum = (v, min, max) => Number.isFinite(+v) && +v >= min && +v <= max;

async function fetchBaseWeather(lat, lon) {
  const u = new URL("https://api.open-meteo.com/v1/forecast");
  u.searchParams.set("latitude", lat);
  u.searchParams.set("longitude", lon);
  u.searchParams.set("current", "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,shortwave_radiation,wind_speed_10m,wind_gusts_10m,uv_index,dew_point_2m");
  u.searchParams.set("minutely_15", "precipitation");
  u.searchParams.set("past_minutely_15", "12");
  u.searchParams.set("forecast_minutely_15", "12");
  u.searchParams.set("hourly", "precipitation,precipitation_probability,weather_code,soil_moisture_0_to_1cm,temperature_2m,apparent_temperature,relative_humidity_2m,dew_point_2m,cloud_cover,shortwave_radiation,et0_fao_evapotranspiration,uv_index,wind_speed_10m,wind_gusts_10m");
  u.searchParams.set("daily", "sunrise,sunset");
  u.searchParams.set("forecast_days", "2");
  u.searchParams.set("past_hours", "12");
  u.searchParams.set("forecast_hours", "24");
  u.searchParams.set("timezone", "auto");
  const r = await fetch(u, { cf: { cacheTtl: 300, cacheEverything: true } });
  if (!r.ok) throw new Error(`base_weather_${r.status}`);
  const d = await r.json();
  d.hourly.evapotranspiration = d.hourly.et0_fao_evapotranspiration || [];
  d.source = "model";
  d.rain_observation = {
    kind: "quarter-hour-model",
    current_intensity: null,
    samples: (d.minutely_15?.time || []).map((time, i) => ({
      time,
      amount: d.minutely_15.precipitation?.[i] ?? 0
    }))
  };
  return d;
}

async function fetchBomObservation() {
  const r = await fetch(BOM_PARRAMATTA_URL, {
    cf: { cacheTtl: 600, cacheEverything: true },
    headers: { "User-Agent": "liugouba-weather/1.0" }
  });
  if (!r.ok) throw new Error(`bom_${r.status}`);
  return normalizeBom(await r.json());
}

async function fetchTomorrow(lat, lon, timezone, key, supplement) {
  const now = Date.now();
  const u = new URL("https://api.tomorrow.io/v4/timelines");
  u.searchParams.set("location", `${lat},${lon}`);
  u.searchParams.set("fields", "temperature,temperatureApparent,humidity,dewPoint,windSpeed,windGust,cloudCover,solarGHI,evapotranspiration,uvIndex,weatherCode,precipitationIntensity,precipitationProbability");
  u.searchParams.set("timesteps", "current,15m,1h");
  u.searchParams.set("startTime", new Date(now - 6 * 3600e3).toISOString());
  u.searchParams.set("endTime", new Date(now + 24 * 3600e3).toISOString());
  u.searchParams.set("units", "metric");
  u.searchParams.set("timezone", timezone);
  u.searchParams.set("apikey", key);
  const r = await fetch(u, { cf: { cacheTtl: 300, cacheEverything: true } });
  if (!r.ok) throw new Error(`tomorrow_${r.status}`);
  return normalizeTomorrow(await r.json(), supplement, now);
}

export async function onRequestGet({ request, env }) {
  const input = new URL(request.url);
  const lat = input.searchParams.get("lat");
  const lon = input.searchParams.get("lon");
  const timezone = input.searchParams.get("timezone") || "Australia/Melbourne";
  if (!validNum(lat, -90, 90) || !validNum(lon, -180, 180) ||
      !/^[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)+$/.test(timezone)) {
    return json({ error: "bad_location" }, 400);
  }

  try {
    const [base, bom] = await Promise.all([
      fetchBaseWeather(lat, lon),
      fetchBomObservation().catch(() => null)
    ]);
    if (bom) base.bom_observation = bom;
    if (!env.TOMORROW_API_KEY) return json(base);
    try {
      return json(await fetchTomorrow(lat, lon, timezone, env.TOMORROW_API_KEY, base));
    } catch {
      // 第三方主源短暂不可用时无感降级，用户端继续得到可用天气。
      return json(base);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "weather_failed";
    return json({ error: message }, 502);
  }
}
