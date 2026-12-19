// Loads US public holidays from the free Nager.Date API (https://date.nager.at).
// Results are cached per year so changing months doesn't refetch.

const holidayCache = new Map();

export async function fetchHolidays(year) {
  if (holidayCache.has(year)) return holidayCache.get(year);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/US`, {
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Holiday request failed with status ${response.status}`);
    }
    const data = await response.json();
    // Keep nationwide holidays only, in a simple shape the view can use.
    const holidays = data
      .filter((holiday) => holiday.global)
      .map((holiday) => ({ date: holiday.date, name: holiday.localName }));
    holidayCache.set(year, holidays);
    return holidays;
  } finally {
    clearTimeout(timeout);
  }
}
