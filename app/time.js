// R5: an incident's time in the viewer's own zone, day before month for EU locales.
const EU = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' '));

/** "28/12 17:35" for EU viewers; elsewhere the order and clock of the viewer's locale ("12/28 11:35 AM"). */
export function localTime(iso, locale = navigator.language, timeZone = undefined) {
  const date = new Date(iso);
  const parts = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', timeZone, numberingSystem: 'latn' }).formatToParts(date);
  const value = (type) => parts.find((p) => p.type === type).value.padStart(2, '0');
  const at = (type) => parts.findIndex((p) => p.type === type);
  // Some EU locales (hu, lt) put the month first by default; the plan wants the day first there too.
  const dayFirst = EU.has(new Intl.Locale(locale).maximize().region) || at('day') < at('month');
  const day = dayFirst ? `${value('day')}/${value('month')}` : `${value('month')}/${value('day')}`;
  return `${day} ${new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(date)}`;
}
