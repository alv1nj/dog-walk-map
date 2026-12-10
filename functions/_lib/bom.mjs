export const BOM_PARRAMATTA_URL = "https://reg.bom.gov.au/fwo/IDN60801/IDN60801.94764.json";
export const BOM_PARRAMATTA = {
  station: "Parramatta North (Masons Drive)",
  station_id: "066124",
  lat: -33.79,
  lon: 151.02
};

const num = value => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

export function normalizeBom(raw) {
  const rows = raw?.observations?.data;
  if (!Array.isArray(rows) || !rows.length) throw new Error("bom_bad_payload");
  const row = rows[0];
  const rain = num(row.rain_trace);
  if (!row.local_date_time_full || rain === null) throw new Error("bom_missing_observation");
  return {
    kind: "bom-station",
    station: BOM_PARRAMATTA.station,
    station_id: BOM_PARRAMATTA.station_id,
    lat: BOM_PARRAMATTA.lat,
    lon: BOM_PARRAMATTA.lon,
    observed_at: row.local_date_time_full,
    rain_since_9am: rain,
    rain_since_9am_wet: rain >= 0.1
  };
}
