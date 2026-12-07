/**
 * Is het donker in Leuven? Daarmee wordt je eiland donker na zonsondergang.
 *
 * De gewone benadering met de declinatie van de zon en de tijdsvereffening; ze zit
 * er hooguit een paar minuten naast, en daarvoor hoeft er geen locatie of API bij.
 */
const LATITUDE = (50.88 * Math.PI) / 180;
const LONGITUDE = 4.7;
/** De zon staat dan net onder de horizon, met de breking van de lucht erbij. */
const HORIZON = Math.sin((-0.833 * Math.PI) / 180);

export function isNight(date: Date = new Date()): boolean {
  const day = (date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86_400_000;
  const angle = (2 * Math.PI * day) / 365;
  const declination =
    0.006918 -
    0.399912 * Math.cos(angle) +
    0.070257 * Math.sin(angle) -
    0.006758 * Math.cos(2 * angle) +
    0.000907 * Math.sin(2 * angle);
  const equation =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(angle) -
      0.032077 * Math.sin(angle) -
      0.014615 * Math.cos(2 * angle) -
      0.040849 * Math.sin(2 * angle));
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes() + equation + 4 * LONGITUDE;
  const hourAngle = ((minutes / 4 - 180) * Math.PI) / 180;
  const height =
    Math.sin(LATITUDE) * Math.sin(declination) + Math.cos(LATITUDE) * Math.cos(declination) * Math.cos(hourAngle);
  return height < HORIZON;
}
