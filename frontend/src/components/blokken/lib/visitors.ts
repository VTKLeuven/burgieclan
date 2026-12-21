import type { AppStudyVisitorKey } from './vtkContract';
import { perLanguage, t } from './lang';

/**
 * Wie er af en toe over je eiland wandelt (december 2026). Het zijn deels mensen die nog
 * leven: zet er enkel een nagekeken feit bij, geen grap over de persoon.
 */
export const VISITORS = perLanguage((): Record<AppStudyVisitorKey, { name: string; fact: string }> => ({
  rector: {
    name: t('De rector', 'The rector'),
    fact: t(
      'Severine Vermeire werd in 2025 de eerste vrouwelijke rector in zes eeuwen universiteit.',
      'In 2025, Severine Vermeire became the first female rector in six centuries of university.',
    ),
  },
  merckx: {
    name: 'Eddy Merckx',
    fact: t(
      'Geboren in Meensel-Kiezegem, en goed voor 525 overwinningen op de weg.',
      'Born in Meensel-Kiezegem, and the winner of 525 road races.',
    ),
  },
  selahsue: {
    name: 'Selah Sue',
    fact: t(
      'Ze studeerde psychologie in Leuven en stond rond haar zeventiende op een open mic in Het Depot.',
      'She studied psychology in Leuven and played an open mic at Het Depot when she was about seventeen.',
    ),
  },
  erasmus: {
    name: 'Erasmus',
    fact: t(
      'Hij woonde van 1517 tot 1521 in Leuven en hielp er het Collegium Trilingue op gang.',
      'He lived in Leuven from 1517 to 1521 and helped get the Collegium Trilingue started.',
    ),
  },
  vesalius: {
    name: 'Andreas Vesalius',
    fact: t(
      'Als student haalde hij lijken van kerkhoven en galgen om het lichaam te bestuderen.',
      'As a student he took corpses from graveyards and gallows to study the body.',
    ),
  },
  lemaitre: {
    name: 'Georges Lemaître',
    fact: t(
      'Hij begon in Leuven als student mijningenieur en kwam later met de theorie van de oerknal.',
      'He started in Leuven as a mining engineering student and later came up with the Big Bang theory.',
    ),
  },
  damiaan: {
    name: t('Pater Damiaan', 'Father Damien'),
    fact: t(
      'De Grootste Belg van 2005. Zijn crypte is in de Sint-Antoniuskapel in Leuven.',
      'Voted the Greatest Belgian in 2005. His crypt is in Saint Anthony\'s Chapel in Leuven.',
    ),
  },
  margriet: {
    name: 'Fiere Margriet',
    fact: t(
      'Volgens de legende dreef haar lichaam in 1225 stroomopwaarts over de Dijle terug naar de stad.',
      'Legend has it that in 1225 her body floated upstream on the Dijle, back into the city.',
    ),
  },
  paepthoon: {
    name: 'Paep Thoon',
    fact: t(
      'De grappenmaker van Leuven in de vijftiende eeuw. Zijn standbeeld staat in de Brusselsestraat.',
      'Leuven\'s prankster of the fifteenth century. His statue stands in the Brusselsestraat.',
    ),
  },
  duif: {
    name: t('Een postduif', 'A racing pigeon'),
    fact: t(
      'New Kim, een duif uit Berlaar, werd in 2020 verkocht voor 1,6 miljoen euro.',
      'New Kim, a pigeon from Berlaar, sold for 1.6 million euros in 2020.',
    ),
  },
  frietkot: {
    name: t('Het frietkot', 'The frietkot'),
    fact: t(
      'De frietkotcultuur staat sinds 2014 op de Vlaamse lijst van immaterieel erfgoed.',
      'Frietkot culture has been on the Flemish list of intangible heritage since 2014.',
    ),
  },
  rosbeiaard: {
    name: t('Het Ros Beiaard', 'The Steed Bayard'),
    fact: t(
      'Het paard van de vier Heemskinderen. De ommegang in Dendermonde is werelderfgoed.',
      'The horse of the four sons of Aymon. Its procession in Dendermonde is World Heritage.',
    ),
  },
  fathi: {
    name: 'Fathi',
    fact: t('De eigenaar van de beste kebabzaak in Leuven.', 'The owner of the best kebab shop in Leuven.'),
  },
}));
