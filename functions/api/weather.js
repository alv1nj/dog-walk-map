import { createWeatherKitToken, normalizeWeatherKit } from "../_lib/weatherkit.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": status === 200 ? "public, max-age=300" : "no-store"
  }
});

const validNum = (v, min, max) => Number.isFinite(+v) && +v >= min && +v <= max;

function weatherURL(lat, lon, timezone, params = {}) {
  const u = new URL(`https://weatherkit.apple.com/api/v1/weather/zh-Hans/${lat}/${lon}`);
  u.searchParams.set("countryCode", "AU");
  u.searchParams.set("timezone", timezone);
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  return u;
}

async function appleFetch(url, token) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`weatherkit_${r.status}`);
  return r.json();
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
    const token = await createWeatherKitToken(env);
    const now = Date.now();
    const hourlyStart = new Date(now - 12 * 3600e3).toISOString();
    const hourlyEnd = new Date(now + 24 * 3600e3).toISOString();
    const mainURL = weatherURL(lat, lon, timezone, {
      dataSets: "currentWeather,forecastHourly,forecastDaily,forecastNextHour",
      hourlyStart,
      hourlyEnd
    });

    // 用同一 Apple 数据源回看过去 3 小时的 15 分钟切片。
    // 这避免把“本小时累计/预报雨量”误判成此刻正在下雨。
    const historyURLs = Array.from({ length: 12 }, (_, i) => {
      const t = new Date(now - (i + 1) * 15 * 60e3).toISOString();
      return weatherURL(lat, lon, timezone, {
        dataSets: "currentWeather",
        currentAsOf: t
      });
    });
    const attributionURL = new URL("https://weatherkit.apple.com/attribution/zh-Hans");
    const [main, attribution, ...past] = await Promise.all([
      appleFetch(mainURL, token),
      appleFetch(attributionURL, token),
      ...historyURLs.map(u => appleFetch(u, token))
    ]);
    return json(normalizeWeatherKit(
      main,
      past.map(x => x.currentWeather).filter(Boolean),
      attribution
    ));
  } catch (error) {
    const message = error instanceof Error ? error.message : "weather_failed";
    return json({ error: message }, message === "weatherkit_not_configured" ? 503 : 502);
  }
}
