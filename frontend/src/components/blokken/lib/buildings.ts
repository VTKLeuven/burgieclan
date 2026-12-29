import { isSecretStudyBuilding, studyBuildingMinutes, studyLandmarkSeconds, type AppStudyAchievementKey, type AppStudyLandmark, type AppStudyThemeKey, type AppStudyTier } from './vtkContract';
import { formatSpan, perLanguage, t } from './lang';

/**
 * De naam en het weetje van elk gebouw. Hoelang je eraan bouwt, staat in het
 * contract (`STUDY_BUILDINGS`, en `STUDY_LANDMARKS` voor de vijf grote). Een weetje verschijnt pas wanneer je het gebouw
 * afwerkte; kijk een jaartal na voor je er een bij zet.
 */
type Info = { name: string; fact: string };

const INFO = perLanguage((): Record<string, Info> => ({
  bos: {
    name: t('Park', 'Park'),
    fact: t('Het park rond het kasteel van Arenberg is 29 hectare groot.', 'The park around Arenberg Castle covers 29 hectares.'),
  },
  fonske: {
    name: 'Fonske',
    fact: t(
      'De universiteit gaf hem in 1975 aan de stad, voor haar 550ste verjaardag. Voluit heet hij Fons Sapientiae, de bron van wijsheid.',
      'The university gave him to the city in 1975, for its 550th birthday. His full name is Fons Sapientiae, the fountain of wisdom.',
    ),
  },
  kot: {
    name: t('Koten', 'Student rooms'),
    fact: t('In Nederland zit je op kamers. Op kot zit je enkel in België.', 'Only in Belgium do students live "op kot"; the Dutch call it "op kamers".'),
  },
  alma3: {
    name: 'Alma 3',
    fact: t('Alma 3 ligt op nummer 3 van de Steengroevenlaan.', 'Alma 3 is at number 3 of the Steengroevenlaan.'),
  },
  cba: {
    name: 'CBA',
    fact: t(
      'Rafael Moneo bouwde de bib in en rond een klooster uit de zestiende eeuw. Ze opende op 1 oktober 2002.',
      'Rafael Moneo built the library in and around a sixteenth-century priory. It opened on 1 October 2002.',
    ),
  },
  begijnhof: {
    name: t('Groot Begijnhof', 'Great Beguinage'),
    fact: t('De universiteit kocht het begijnhof in 1962. Sinds 1998 is het werelderfgoed.', 'The university bought the beguinage in 1962. It has been World Heritage since 1998.'),
  },
  totem: {
    name: t('De kever', 'The beetle'),
    fact: t(
      'Totem van Jan Fabre, een kever op een naald van 23 meter. De universiteit gaf hem aan de stad toen ze 575 jaar bestond.',
      'Totem by Jan Fabre, a beetle on a 23-metre needle. The university gave it to the city for its 575th birthday.',
    ),
  },
  molen: {
    name: t('De molen', 'The mill'),
    fact: t(
      'De watermolen naast het kasteel dateert van rond 1636, maar op die plek stond al voor 1286 een molen.',
      'The watermill next to the castle dates from around 1636, but a mill stood there before 1286.',
    ),
  },
  gasthuis: {
    name: 'Gasthuisberg',
    fact: t(
      'In 1971 viel de keuze op deze heuvel. Kindergeneeskunde was in 1975 als eerste in gebruik.',
      'This hill was chosen in 1971. Paediatrics was the first part in use, in 1975.',
    ),
  },
  oudemarkt: {
    name: 'Oude Markt',
    fact: t('Ze noemen de Oude Markt de langste toog van Europa.', 'The Oude Markt is nicknamed the longest bar in Europe.'),
  },
  mtm: {
    name: t('Materiaalkunde', 'Materials Engineering'),
    fact: t('Hier onderzoeken ze metalen, keramiek, polymeren en composieten.', 'They research metals, ceramics, polymers and composites here.'),
  },
  park: {
    name: t('Abdij van Park', 'Park Abbey'),
    fact: t('De abdij werd gesticht in 1129.', 'The abbey was founded in 1129.'),
  },
  station: {
    name: t('Station', 'Station'),
    fact: t('Henri Fouquet ontwierp het station in 1875. Het opende in 1879.', 'Henri Fouquet designed the station in 1875. It opened in 1879.'),
  },
  tti: {
    name: 'TTI',
    fact: t('Het Thermotechnisch Instituut is een beschermd monument.', 'The Thermotechnical Institute is a listed monument.'),
  },
  kasteel: {
    name: t('Kasteel van Arenberg', 'Arenberg Castle'),
    fact: t('De hertog van Arenberg schonk het kasteel in 1916 aan de universiteit.', 'The Duke of Arenberg donated the castle to the university in 1916.'),
  },
  pieter: {
    name: t('Sint-Pieterskerk', "Saint Peter's Church"),
    fact: t(
      'Er waren drie torens gepland, de hoogste van ongeveer 150 meter. In 1541 stopten de werken, en enkel de voet staat er.',
      'Three towers were planned, the highest about 150 metres. Work stopped in 1541, and only the base was built.',
    ),
  },
  michiel: {
    name: t('Sint-Michielskerk', "Saint Michael's Church"),
    fact: t(
      'De gevel lijkt op een altaar. In 1944 werd de kerk bijna helemaal verwoest, maar net die gevel bleef staan.',
      'The façade looks like an altar. In 1944 the church was almost completely destroyed, but that façade survived.',
    ),
  },
  gerechtshof: {
    name: t('Gerechtshof', 'Courthouse'),
    fact: t('Het gerechtshof staat aan het Smoldersplein en is van architect Oscar Francotte.', 'The courthouse is on the Smoldersplein and was designed by Oscar Francotte.'),
  },
  hal: {
    name: t('Universiteitshal', 'University Hall'),
    fact: t('Dit was de middeleeuwse lakenhal. Nu zit het bestuur van KU Leuven er.', 'This was the medieval cloth hall. Now it houses the administration of KU Leuven.'),
  },
  kruidtuin: {
    name: t('Kruidtuin', 'Botanical garden'),
    fact: t(
      'De oudste botanische tuin van België. De universiteit legde hem in 1738 aan voor haar studenten geneeskunde, toen nog op een andere plek.',
      'The oldest botanical garden in Belgium. The university created it in 1738 for its medical students, then still at another spot.',
    ),
  },
  wijk: {
    name: t('Studentenwijk Arenberg', 'Arenberg residences'),
    fact: t(
      'De residenties zijn vernoemd naar bergen, zoals de Eiger, de K2 en de Annapurna.',
      'The residences are named after mountains, such as the Eiger, K2 and Annapurna.',
    ),
  },
  cw: {
    name: t('Computerwetenschappen', 'Computer Science'),
    fact: t(
      'Het departement houdt een online museum bij van zijn oude computers, van rekenlat tot server.',
      'The department keeps an online museum of its old computers, from slide rule to server.',
    ),
  },
  bouwkunde: {
    name: t('Bouwkunde', 'Civil Engineering'),
    fact: t(
      'Het hoort bij de Speciale Scholen voor Ingenieurs, de oudste universiteitsgebouwen op de campus. Ze zijn beschermd als stadsgezicht.',
      'It is part of the Special Schools for Engineers, the oldest university buildings on the campus. They are a listed site.',
    ),
  },
  quadrivium: {
    name: 'Quadrivium',
    fact: t(
      'In Aula Rosalind Franklin kunnen 600 studenten zitten.',
      'Aula Rosalind Franklin seats 600 students.',
    ),
  },
  landbouw: {
    name: t('Landbouwinstituut', 'Agricultural Institute'),
    fact: t(
      'Kanunnik Raymond Lemaire ontwierp het, en het werd gebouwd in 1937. Het is een beschermd monument.',
      'Canon Raymond Lemaire designed it, and it was built in 1937. It is a listed monument.',
    ),
  },
  esat: {
    name: t('Elektrotechniek (ESAT)', 'Electrical Engineering (ESAT)'),
    fact: t(
      'ESAT was oorspronkelijk de afkorting van vier onderzoeksdomeinen van het departement.',
      'ESAT was originally an abbreviation of four research areas of the department.',
    ),
  },
  gevangenis: {
    name: t('De gevangenis', 'The prison'),
    fact: t(
      'Leuven-Centraal heeft zes vleugels in een ster en is in gebruik sinds 1 oktober 1860.',
      'Leuven Central has six wings in a star and has been in use since 1 October 1860.',
    ),
  },
  ohl: {
    name: t('Stadion van OHL', 'OHL stadium'),
    fact: t(
      'Den Dreef heette tot 2002 Leuvens Sportcentrum. Het veranderde van naam toen OHL ontstond.',
      'Den Dreef was called Leuvens Sportcentrum until 2002. It changed its name when OHL was founded.',
    ),
  },
  keizersberg: {
    name: 'Keizersberg',
    fact: t(
      'In 1230 liet de hertog van Brabant hier een burcht bouwen. Ze werd afgebroken in 1782; de abdij kwam er pas in de negentiende eeuw.',
      'In 1230 the Duke of Brabant had a castle built here. It was demolished in 1782; the abbey only came in the nineteenth century.',
    ),
  },
  kbc: {
    name: 'KBC',
    fact: t(
      'Het werd ontworpen als regionaal hoofdkantoor van CERA en was af in 1991.',
      'It was designed as a regional headquarters for CERA and completed in 1991.',
    ),
  },
  bib: {
    name: t('Universiteitsbibliotheek', 'University Library'),
    fact: t('In de toren hangen 63 klokken. Voor 1983 waren dat er 48.', 'There are 63 bells in the tower. Before 1983 there were 48.'),
  },
  imec: {
    name: 'imec',
    fact: t('De toren van imec telt zestien verdiepingen.', 'The imec tower has sixteen floors.'),
  },
  stadhuis: {
    name: t('Stadhuis', 'Town Hall'),
    fact: t(
      'De nissen bleven eeuwen leeg. De meer dan 230 beelden kwamen er pas in de negentiende eeuw in.',
      'The niches stayed empty for centuries. The 230-plus statues were only added in the nineteenth century.',
    ),
  },
  wtk: {
    name: t('Werktuigkunde', 'Mechanical Engineering'),
    fact: t(
      'Werktuigkunde ligt op Celestijnenlaan 300. Je herkent het gebouw aan het tandwiel voor de deur.',
      'Mechanical Engineering is at Celestijnenlaan 300. You can spot the building by the gear in front of it.',
    ),
  },
  lerkeveld: {
    name: 'Lerkeveld',
    fact: t(
      'Het Jezuïetenhuis op Lerkeveld was vroeger een college waar jezuïeten filosofie en theologie studeerden.',
      'The Jesuit house at Lerkeveld used to be a college where Jesuits studied philosophy and theology.',
    ),
  },
  bioscience: {
    name: 'Bioscience Centre',
    fact: t(
      'Gloednieuw: pas ingehuldigd op 20 juni 2025. Veertien verdiepingen en meer dan 30.000 m², verdwalen mag dus.',
      'Brand new: it only opened on 20 June 2025. Fourteen floors and over 30,000 m², so getting lost is allowed.',
    ),
  },
  chemtech: {
    name: 'Chem&Tech',
    fact: t(
      'In 2009 won SVR-Architects de wedstrijd om het te mogen ontwerpen. Het is 11.200 m² groot.',
      'SVR-Architects won the competition to design it in 2009. It is 11,200 m² big.',
    ),
  },
  atletiek: {
    name: t('Atletiekpiste', 'Athletics track'),
    fact: t(
      'Hier loopt elk jaar de 24 urenloop. Het terrein hoorde bij het Instituut voor Lichamelijke Opvoeding, dat in 1939 openging.',
      'This is where the 24-hour relay is run every year. The grounds belonged to the Institute of Physical Education, which opened in 1939.',
    ),
  },
  heverlee: {
    name: t('Station Heverlee', 'Heverlee station'),
    fact: t(
      'Het oude stationsgebouw van Heverlee is al lang geen station meer. De trein stopt er wel nog.',
      'The old station building in Heverlee stopped being a station long ago. Trains still stop there though.',
    ),
  },
  heilighart: {
    name: 'Heilig Hartinstituut',
    fact: t(
      'De school is opgericht door de zusters Annuntiaten van Heverlee. Het Helleputtegebouw is beschermd erfgoed.',
      'The school was founded by the Annunciate Sisters of Heverlee. The Helleputte building is a protected monument.',
    ),
  },
  brabanthal: {
    name: 'Brabanthal',
    fact: t(
      'Open sinds 16 augustus 1995, en dat was een idee van de stad. Bijna 6000 m² onder één dak.',
      'Open since 16 August 1995, and it was the city\'s idea. Almost 6,000 m² under one roof.',
    ),
  },
  sportoase: {
    name: 'Sportoase',
    fact: t(
      'Voor jij hier baantjes trok, stond hier van 1929 tot 1989 een fabriek van Philips. In 1995 kocht de stad de site.',
      'Before you were swimming laps here, Philips had a factory on this spot from 1929 to 1989. The city bought the site in 1995.',
    ),
  },
  ebib: {
    name: 'EBIB',
    fact: t(
      'De economisten zitten hier sinds 1994. Van 1880 tot 1983 was het gebouw het Koninklijk Atheneum, een middelbare school dus.',
      'The economists have been here since 1994. From 1880 to 1983 the building was the Royal Athenaeum, so a secondary school.',
    ),
  },
  groept: {
    name: 'Groep T',
    fact: t(
      'Groep T begon in 1886 als een school van Joris Helleputte. In het gebouw van 1996 loopt één lange gang in een spiraal langs alle lokalen.',
      'Groep T started in 1886 as a school of Joris Helleputte. In the 1996 building, one long corridor spirals past all the classrooms.',
    ),
  },
  pauscollege: {
    name: t('Pauscollege', 'Pope\'s College'),
    fact: t(
      'Een echte paus, Adrianus VI, liet zijn huis in 1523 na aan de unief, voor studenten theologie. In 1775 stortte het in, dus wat je nu ziet is herbouwd.',
      'An actual pope, Adrian VI, left his house to the university in 1523, for theology students. It collapsed in 1775, so what you see now was rebuilt.',
    ),
  },
  devalk: {
    name: 'De Valk',
    fact: t(
      'De oude unief had vier pedagogieën, en enkel van De Valk staan de gebouwen er nog. Sinds 1962 zit Rechten hier.',
      'The old university had four pedagogies, and only De Valk\'s buildings are still standing. Law has been here since 1962.',
    ),
  },
  agora: {
    name: 'Agora',
    fact: t(
      'Agora was vroeger het Instituut voor Farmaceutische Wetenschappen, gebouwd van 1931 tot 1934. Sinds april 2013 kan je hier blokken.',
      'Agora used to be the Institute of Pharmaceutical Sciences, built from 1931 to 1934. You have been able to study here since April 2013.',
    ),
  },
  fsw: {
    name: t('Sociale Wetenschappen', 'Social Sciences'),
    fact: t(
      'Kijk eens goed naar de zonwering aan de inkom: dat is een gedicht van Paul van Ostaijen, het Alpejagerslied, uitgesneden in staal.',
      'Take a closer look at the sunscreen at the entrance: it is a poem by Paul van Ostaijen, the Alpejagerslied, cut out of steel.',
    ),
  },
  erasmushuis: {
    name: 'Erasmushuis',
    fact: t(
      'Gebouwd van 1972 tot 1975, naar een ontwerp van het bureau TED van Marc Dessauvage.',
      'Built from 1972 to 1975, designed by the firm TED of Marc Dessauvage.',
    ),
  },
  stadskantoor: {
    name: t('Stadskantoor', 'City Office'),
    fact: t(
      'Sinds december 2008 zit de stad hier, en niet meer in het stadhuis. Het beeld voor de deur kreeg Leuven cadeau van imec.',
      'Since December 2008 the city has worked from here instead of the town hall. The statue out front was a gift from imec.',
    ),
  },
  martelaren: {
    name: 'Martelarenplein',
    fact: t(
      'Het monument is voor de burgers die de Duitsers in augustus 1914 executeerden. Het kwam er in 1925, ontworpen door Achilles De Bondt, met beelden van Marcel Wolfers.',
      'The monument is for the citizens the Germans executed in August 1914. It went up in 1925, designed by Achilles De Bondt, with sculptures by Marcel Wolfers.',
    ),
  },
  busstation: {
    name: t('Busstation', 'Bus station'),
    fact: t(
      'Elke dag komen hier zo\'n 45.000 reizigers langs. Daarmee is het het drukste busstation van Vlaanderen.',
      'About 45,000 passengers come through here every day. That makes it the busiest bus station in Flanders.',
    ),
  },
  rdsplein: {
    name: 'Rector De Somerplein',
    fact: t(
      'Tot 2011 heette dit nog het Maarschalk Fochplein. Nu is het genoemd naar Pieter De Somer, de eerste rector van de Nederlandstalige KU Leuven.',
      'Until 2011 this was still called the Marshal Foch Square. Now it is named after Pieter De Somer, the first rector of the Dutch-speaking KU Leuven.',
    ),
  },
  lemmens: {
    name: 'Lemmensinstituut',
    fact: t(
      'Het Lemmens begon in 1879 in Mechelen, opgericht door de bisschoppen. In 1968 verhuisde het naar Leuven, naar de oude gebouwen van de Alexianen.',
      'The Lemmens started in 1879 in Mechelen, founded by the bishops. In 1968 it moved to Leuven, into the old buildings of the Alexian Brothers.',
    ),
  },
  maartensdal: {
    name: 'Sint-Maartensdal',
    fact: t(
      'Renaat Braem tekende de wijk: drie torens en drie lage blokken, gebouwd van 1960 tot 1971.',
      'Renaat Braem designed the estate: three towers and three low blocks, built from 1960 to 1971.',
    ),
  },
  devaart: {
    name: 'De Vaart',
    fact: t(
      'De Vaart werd gegraven tussen 1750 en 1752 en loopt zo\'n 30 kilometer tot aan de Dijle.',
      'The canal was dug between 1750 and 1752 and runs for about 30 kilometres, all the way to the Dijle.',
    ),
  },
  abinbev: {
    name: 'AB InBev',
    fact: t(
      'Op een flesje Stella staat 1366, maar brouwerij Den Hoorn duikt pas in 1466 echt op in de bronnen. In 1717 kocht Sebastiaan Artois ze.',
      'A bottle of Stella says 1366, but the Den Hoorn brewery only really shows up in the records in 1466. Sebastiaan Artois bought it in 1717.',
    ),
  },
  hal5: {
    name: 'HAL 5',
    fact: t(
      'In 1863 gebouwd als hal van de Centrale Werkplaats, waar treinen gebouwd en hersteld werden. In 1993 ging die dicht.',
      'Built in 1863 as a hall of the Central Workshop, where trains were built and repaired. The workshop closed in 1993.',
    ),
  },
  waaiberg: {
    name: 'De Waaiberg',
    fact: t(
      'Tot 1992 heette dit het Thier-Brau-Hof. Onder de brasserie zit een feestzaal.',
      'Until 1992 this was the Thier-Brau-Hof. There is a party hall under the brasserie.',
    ),
  },
  thomasmorus: {
    name: 'Thomas Morus',
    fact: t(
      'Genoemd naar Thomas More. Zijn Utopia werd in 1516 voor het eerst gedrukt in Leuven, bij Dirk Martens.',
      'Named after Thomas More. His Utopia was first printed in 1516 in Leuven, by Dirk Martens.',
    ),
  },
  nijl: {
    name: 'De Nijl',
    fact: t('Fathi, de eigenaar van de beste kebabzaak in Leuven.', 'Fathi, the owner of the best kebab shop in Leuven.'),
  },
  jansenius: {
    name: t('Janseniustoren', 'Jansenius Tower'),
    fact: t(
      'Samen met de toren ernaast vormde hij de waterpoort waardoor de schepen op de Dijle de stad binnenvoeren.',
      'Together with the tower next to it, this was the water gate through which ships on the Dijle entered the city.',
    ),
  },
  tweebronnen: {
    name: 'Tweebronnen',
    fact: t(
      'Henry van de Velde tekende dit als technische school van de stad. Nu is het de bibliotheek.',
      'Henry van de Velde designed this as the city\'s technical school. Today it is the public library.',
    ),
  },
  tafelrond: {
    name: 'Tafelrond',
    fact: t(
      'Het gildehuis van Matheus de Layens uit de vijftiende eeuw werd afgebroken. Dit is de herbouw, die in 1930 opende als Nationale Bank.',
      'The fifteenth-century guildhall by Matheus de Layens was demolished. This is the rebuilt version, which opened in 1930 as the National Bank.',
    ),
  },
  museumm: {
    name: 'M Leuven',
    fact: t(
      'Stéphane Beel tekende de nieuwbouw. Het museum ging op 20 september 2009 open.',
      'Stéphane Beel designed the new building. The museum opened on 20 September 2009.',
    ),
  },
  vlierbeek: {
    name: t('Abdij van Vlierbeek', 'Vlierbeek Abbey'),
    fact: t('De abdij werd in 1125 gesticht en vierde in 2025 haar 900ste verjaardag.', 'The abbey was founded in 1125 and celebrated its 900th birthday in 2025.'),
  },
  geertrui: {
    name: t('Sint-Geertruikerk', 'Saint Gertrude\'s Church'),
    fact: t(
      'De stenen spits is van 1453 en een ontwerp van Jan van Ruysbroeck, die ook de toren van het Brusselse stadhuis bouwde.',
      'The stone spire dates from 1453 and was designed by Jan van Ruysbroeck, who also built the tower of Brussels Town Hall.',
    ),
  },
  spui: {
    name: t('Grote Spui', 'Grote Spui water gate'),
    fact: t(
      'Hier kwam de Dijle de stad binnen. De Spui was in 1365 af, als sluitstuk van de tweede stadsmuur.',
      'This is where the Dijle entered the city. It was finished in 1365 as the closing piece of the second city wall.',
    ),
  },
  anatomie: {
    name: t('Anatomisch Theater', 'Anatomical Theatre'),
    fact: t(
      'Joris Helleputte ontwierp het. Het ging open in 1877, met plaats voor 200 studenten rond de snijtafel.',
      'Designed by Joris Helleputte. It opened in 1877, with room for 200 students around the dissection table.',
    ),
  },
  wijsbegeerte: {
    name: t('Wijsbegeerte', 'Institute of Philosophy'),
    fact: t(
      'Het huis met de houten gevel is zestiende-eeuws. Het instituut werd in 1889 gesticht door Mercier.',
      'The house with the wooden front dates from the sixteenth century. Mercier founded the institute in 1889.',
    ),
  },
  schouwburg: {
    name: t('Stadsschouwburg', 'City Theatre'),
    fact: t('Stadsarchitect Edward Lavergne tekende ze. Ze ging open op 3 september 1867.', 'Designed by city architect Edward Lavergne. It opened on 3 September 1867.'),
  },
  kwinten: {
    name: t('Sint-Kwintenskerk', 'Saint Quentin\'s Church'),
    fact: t('Het koor werd gebouwd tussen 1430 en 1450, op een heuvel langs de Naamsestraat.', 'The choir was built between 1430 and 1450, on a hill along Naamsestraat.'),
  },
  jacob: {
    name: t('Sint-Jacobskerk', 'Saint James\' Church'),
    fact: t(
      'De klok hangt buiten aan de toren. De kerk staat op moerasgrond en ging in 1963 dicht omdat ze bleef verzakken.',
      'The bell hangs on the outside of the tower. The church stands on marshland and closed in 1963 because it kept sinking.',
    ),
  },
  stuk: {
    name: 'STUK',
    fact: t('Vroeger zaten hier de labo\'s van scheikunde. Het kunstencentrum verhuisde er in 2002 naartoe.', 'This used to be the chemistry labs. The arts centre moved in in 2002.'),
  },
  donatus: {
    name: t('Sint-Donatustoren', 'Saint Donatus Tower'),
    fact: t(
      'De toren hoorde bij de eerste stadsmuur van Leuven. Een stuk van die muur in het park stortte in 2011 in.',
      'The tower was part of the first city wall of Leuven. A stretch of that wall in the park collapsed in 2011.',
    ),
  },
  iers: {
    name: t('Iers College', 'Irish College'),
    fact: t(
      'Ierse minderbroeders stichtten het in 1607. Sinds 1983 zit er het Leuvens Instituut voor Ierland in Europa.',
      'Irish Franciscans founded it in 1607. Since 1983 it has housed the Leuven Institute for Ireland in Europe.',
    ),
  },
  provincie: {
    name: t('Provinciehuis', 'Provincial House'),
    fact: t(
      'Een ontwerp van de Portugese architect Gonçalo Byrne, gekozen in een internationale wedstrijd.',
      'Designed by the Portuguese architect Gonçalo Byrne, chosen in an international competition.',
    ),
  },
  theokot: {
    name: 'Theokot',
    fact: t(
      'De broodjesbar van VTK, in Kasteelpark Arenberg op nummer 41.',
      'The VTK sandwich bar, at number 41 of Kasteelpark Arenberg.',
    ),
  },
  // Het verborgen gebouw: enkel het praesidium en wie het bestuur aanduidt, ziet het.
  triflexkot: {
    name: 'Triflexkot',
    fact: t('Het Triflexkot staat in de Minderbroedersstraat, op nummer 27.', 'The Triflexkot is at number 27 of the Minderbroedersstraat.'),
  },
}));

/** Een gebouw dat deze app nog niet kent, komt van een nieuwere server. */
export function buildingName(key: string): string {
  return INFO()[key]?.name ?? t('Nieuw gebouw', 'New building');
}

export function buildingFact(key: string): string | null {
  return INFO()[key]?.fact ?? null;
}

/** Hoelang je aan dit gebouw bouwt. */
export function minutesOf(key: string): number {
  return studyBuildingMinutes(key) ?? 10;
}

/**
 * Hoelang je aan dit gebouw bouwt, of `seconds` die eraan besteed zijn, als tekst. Een verborgen
 * gebouw (`STUDY_SECRET_BUILDINGS`) telt altijd in minuten: het Triflexkot duurt 67 min, en niet 1u 07.
 */
export function buildingSpan(key: string, seconds = minutesOf(key) * 60): string {
  return isSecretStudyBuilding(key) ? `${Math.max(0, Math.round(seconds / 60))} min` : formatSpan(seconds);
}

/** Hoever een groot bouwwerk staat, van 0 tot 1; pas op 1 is het af. */
export function landmarkProgress(landmark: AppStudyLandmark): number {
  return landmark.completed ? 1 : Math.min(0.99, landmark.seconds / (studyLandmarkSeconds(landmark.key) ?? Infinity));
}

/** "12 u van 300 u"; de minuten doen er bij zo'n doel enkel toe in het eerste uur. */
export function landmarkLine(landmark: AppStudyLandmark): string {
  if (landmark.completed) return t('Af', 'Finished');
  const goal = formatSpan(studyLandmarkSeconds(landmark.key) ?? 0);
  const done = formatSpan(landmark.seconds < 3600 ? landmark.seconds : Math.floor(landmark.seconds / 3600) * 3600);
  return t(`${done} van ${goal}`, `${done} of ${goal}`);
}

type AchievementText = {
  /** De naam van brons, zoals de prestatie altijd heette. */
  name: string;
  hint: string;
  building: string;
  /** De naam bij een niveau, met het doel in uren voor tijd en anders als aantal. */
  named: (target: number, tier: AppStudyTier) => string;
};

export const ACHIEVEMENT_TEXT = perLanguage((): Record<AppStudyAchievementKey, AchievementText> => ({
  first: {
    name: t('Eerste gebouw', 'First building'),
    hint: t('Werk een gebouw af', 'Finish a building'),
    building: 'kot',
    named: (n) => (n === 1 ? t('Eerste gebouw', 'First building') : t(`${n} gebouwen af`, `${n} buildings finished`)),
  },
  cba10: {
    name: t('10 keer de CBA', 'The CBA 10 times'),
    hint: t('60 minuten per keer', '60 minutes each time'),
    building: 'cba',
    named: (n) => t(`${n} keer de CBA`, `The CBA ${n} times`),
  },
  week25: {
    name: t('25 uur in een week', '25 hours in a week'),
    hint: t('Van maandag tot zondag', 'Monday to Sunday'),
    building: 'kasteel',
    named: (n) => t(`${n} uur in een week`, `${n} hours in a week`),
  },
  early5: {
    name: t('5 keer begonnen voor 8 uur', 'Started before 8 am 5 times'),
    hint: t('Telt vanaf 25 minuten', 'Counts from 25 minutes'),
    building: 'station',
    named: (n) => t(`${n} keer begonnen voor 8 uur`, `Started before 8 am ${n} times`),
  },
  streak14: {
    name: t('14 dagen op rij', '14 days in a row'),
    hint: t('Een vrije dag breekt de reeks niet', 'A day off does not break the streak'),
    building: 'stadhuis',
    named: (n) => t(`${n} dagen op rij`, `${n} days in a row`),
  },
  all: {
    name: t('Alle gebouwen een keer', 'Every building once'),
    hint: t('Kijk bij Gebouwen wat je nog mist', 'See what you miss under Buildings'),
    building: 'imec',
    named: (_n, tier) =>
      tier === 'goud'
        ? t('Alle gebouwen vijf keer', 'Every building five times')
        : tier === 'zilver'
          ? t('Alle gebouwen drie keer', 'Every building three times')
          : t('Alle gebouwen een keer', 'Every building once'),
  },
  hours: {
    name: t('25 uur gestudeerd', '25 hours studied'),
    hint: t('Alles samen, sinds je begon', 'All together, since you started'),
    building: 'pieter',
    named: (n) => t(`${n} uur gestudeerd`, `${n} hours studied`),
  },
  visits: {
    name: t('5 keer op bezoek', '5 visits'),
    hint: t('Laat iets achter bij een groepsgenoot', 'Leave something for a group member'),
    building: 'begijnhof',
    named: (n) => t(`${n} keer op bezoek`, `${n} visits`),
  },
}));

/** Een prestatie die in seconden telt; die toont de app in uren. */
export const ACHIEVEMENT_IN_TIME: ReadonlySet<AppStudyAchievementKey> = new Set(['week25', 'hours']);

export const TIER_NAMES = perLanguage((): Record<AppStudyTier, string> => ({
  brons: t('Brons', 'Bronze'),
  zilver: t('Zilver', 'Silver'),
  goud: t('Goud', 'Gold'),
}));

export const THEME_NAMES = perLanguage((): Record<AppStudyThemeKey, string> => ({
  gewoon: t('Zomer', 'Summer'),
  herfst: t('Herfst', 'Autumn'),
  lente: t('Lente', 'Spring'),
  winter: t('Winter', 'Winter'),
}));
