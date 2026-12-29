const releaseVersion = /^(\d+\.\d+\.\d+)(?:-beta\.(\d+))?$/;
const canaryVersion = /^canary-(\d{4})(\d{4})\.\d{6}-([a-f0-9]{7,40})$/;

export function validVersion(value: unknown): value is string {
  return typeof value === 'string' && (releaseVersion.test(value) || canaryVersion.test(value));
}

// Promotions keep the version of the original build, regardless of channel.
export function formatVersion(version: string, locale: string): [title: string, detail: string] {
  const canary = canaryVersion.exec(version);
  // iOS stores the commit date and time as integers: YYYY.MMDD.HHMMSS.
  const stamp = canary ?? /^(20\d\d)\.(\d{3,4})\.(\d{1,6})$/.exec(version);
  if (!stamp) {
    const release = releaseVersion.exec(version);
    if (!release) return [version, ''];
    const [, base, beta] = release;
    return [beta ? base + ' Beta ' + beta : 'Crychic ' + base, ''];
  }

  const [, year, monthDay, revision] = stamp;
  const day = +monthDay % 100;
  const date = new Date(+year, Math.floor(+monthDay / 100) - 1, day);
  if (date.getDate() !== day || date.getFullYear() !== +year) return [version, ''];

  let detail = revision.slice(0, 7);
  if (!canary) {
    const time = revision.padStart(6, '0');
    if (!/^([01]\d|2[0-3])([0-5]\d){2}$/.test(time)) return [version, ''];
    detail = time.slice(0, 2) + ':' + time.slice(2, 4);
  }
  const dates = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' });
  return [dates.format(date), detail];
}
