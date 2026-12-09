/**
 * Globe Trotter – geography knowledge bank.
 *
 * Content reviewed: 139 countries with capitals (+11 name-only countries used for landmark /
 * continent options), 56 landmarks and 78 physical-geography facts. Every item was checked in a
 * dedicated review pass for correctness, stability over time and ambiguity. Deliberately excluded:
 * disputed, shared, moving or recently moved capitals (e.g. Israel, Bolivia, South Africa, Myanmar,
 * Indonesia, Kazakhstan, Sri Lanka, Netherlands, Côte d'Ivoire, Nigeria, Tanzania, Palestine, Taiwan,
 * Kosovo, Benin, Malaysia, Switzerland, Montenegro, Eswatini, Burundi, Egypt, Iran, Equatorial Guinea,
 * Sudan, South Sudan, Yemen, Libya, Palau, Kiribati), recently renamed places (North Macedonia,
 * Cabo Verde, Denali, the Gulf of Mexico), city-states whose capital shares the country's name,
 * populations, rankings that change and anything political. Transcontinental countries and the
 * Caribbean / Central America are never asked as "which continent" questions.
 */

export type Continent = "AF" | "AS" | "EU" | "NA" | "SA" | "OC";

export const CONTINENT_NAME: Record<Continent, string> = {
  AF: "Africa", AS: "Asia", EU: "Europe", NA: "North America", SA: "South America", OC: "Oceania",
};

/** Tier: 1 = well known (EASY), 2 = broader (NORMAL), 3 = whole set (HARD). */
export type Tier = 1 | 2 | 3;

export interface Country {
  /** Country name as shown to players. */
  n: string;
  /** Capital city; omitted for name-only entries (used as landmark / continent options). */
  c?: string;
  k: Continent;
  t: Tier;
  /** true = never ask "which continent" (transcontinental, Caribbean, Central America). */
  x?: boolean;
  /** Needs "the" mid-sentence (e.g. "the Philippines"). */
  the?: boolean;
  /** Hand-written fact about the capital. */
  note?: string;
  /** Famous non-capital cities used as tempting wrong answers for "capital of" questions. */
  decoys?: string[];
}

export const COUNTRIES: Country[] = [
  // ---- Europe ----
  { n: "France", c: "Paris", k: "EU", t: 1, note: "Paris grew up on the banks of the Seine, around the Île de la Cité.", decoys: ["Lyon", "Marseille"] },
  { n: "Germany", c: "Berlin", k: "EU", t: 1, note: "Berlin has been the capital of reunified Germany since 1990.", decoys: ["Munich", "Frankfurt"] },
  { n: "Italy", c: "Rome", k: "EU", t: 1, note: "Rome completely surrounds Vatican City, the world's smallest country.", decoys: ["Milan"] },
  { n: "Spain", c: "Madrid", k: "EU", t: 1, note: "Madrid sits near the geographic centre of the Iberian Peninsula.", decoys: ["Barcelona"] },
  { n: "Portugal", c: "Lisbon", k: "EU", t: 1, note: "Lisbon lies where the River Tagus meets the Atlantic.", decoys: ["Porto"] },
  { n: "United Kingdom", the: true, c: "London", k: "EU", t: 1, note: "London stands on the River Thames.", decoys: ["Manchester"] },
  { n: "Ireland", c: "Dublin", k: "EU", t: 1, note: "Dublin is split in two by the River Liffey.", decoys: ["Cork"] },
  { n: "Belgium", c: "Brussels", k: "EU", t: 2, note: "Brussels hosts the headquarters of many European Union institutions.", decoys: ["Antwerp"] },
  { n: "Austria", c: "Vienna", k: "EU", t: 1, note: "Vienna lies on the Danube and was the seat of the Habsburg emperors.", decoys: ["Salzburg"] },
  { n: "Poland", c: "Warsaw", k: "EU", t: 1, note: "Warsaw's historic Old Town was rebuilt after the Second World War.", decoys: ["Kraków"] },
  { n: "Czech Republic", the: true, c: "Prague", k: "EU", t: 2, note: "Prague's historic centre straddles the Vltava River." },
  { n: "Slovakia", c: "Bratislava", k: "EU", t: 2, note: "Bratislava lies on the Danube, bordering both Austria and Hungary." },
  { n: "Hungary", c: "Budapest", k: "EU", t: 2, note: "Budapest was formed in 1873 by uniting Buda, Óbuda and Pest." },
  { n: "Romania", c: "Bucharest", k: "EU", t: 2 },
  { n: "Bulgaria", c: "Sofia", k: "EU", t: 2, note: "Sofia sits at the foot of Vitosha mountain." },
  { n: "Greece", c: "Athens", k: "EU", t: 1, note: "Athens is overlooked by the Acropolis and the Parthenon.", decoys: ["Thessaloniki"] },
  { n: "Denmark", c: "Copenhagen", k: "EU", t: 1, decoys: ["Aarhus"] },
  { n: "Norway", c: "Oslo", k: "EU", t: 1, note: "Oslo sits at the head of the Oslofjord.", decoys: ["Bergen"] },
  { n: "Sweden", c: "Stockholm", k: "EU", t: 1, note: "Stockholm is built across 14 islands where Lake Mälaren meets the Baltic.", decoys: ["Gothenburg"] },
  { n: "Finland", c: "Helsinki", k: "EU", t: 2, note: "Helsinki lies on the Gulf of Finland." },
  { n: "Iceland", c: "Reykjavík", k: "EU", t: 2, note: "Reykjavík is the northernmost capital of a sovereign state." },
  { n: "Estonia", c: "Tallinn", k: "EU", t: 3, note: "Tallinn's medieval Old Town is a UNESCO World Heritage Site." },
  { n: "Latvia", c: "Riga", k: "EU", t: 3, note: "Riga lies where the Daugava River meets the Gulf of Riga." },
  { n: "Lithuania", c: "Vilnius", k: "EU", t: 3 },
  { n: "Ukraine", c: "Kyiv", k: "EU", t: 2, note: "Kyiv lies on the Dnipro River." },
  { n: "Belarus", c: "Minsk", k: "EU", t: 3 },
  { n: "Moldova", c: "Chișinău", k: "EU", t: 3 },
  { n: "Serbia", c: "Belgrade", k: "EU", t: 2, note: "Belgrade stands where the Sava River joins the Danube." },
  { n: "Croatia", c: "Zagreb", k: "EU", t: 2, decoys: ["Split"] },
  { n: "Slovenia", c: "Ljubljana", k: "EU", t: 3 },
  { n: "Bosnia and Herzegovina", c: "Sarajevo", k: "EU", t: 3 },
  { n: "Albania", c: "Tirana", k: "EU", t: 3 },
  { n: "Malta", c: "Valletta", k: "EU", t: 3, note: "The whole of Valletta is a UNESCO World Heritage Site." },
  { n: "Russia", c: "Moscow", k: "EU", t: 1, x: true, note: "Moscow's Kremlin and Red Square lie on the Moskva River.", decoys: ["Saint Petersburg"] },
  { n: "Andorra", c: "Andorra la Vella", k: "EU", t: 3, note: "Andorra la Vella, high in the Pyrenees, is one of Europe's highest capitals." },
  { n: "Liechtenstein", c: "Vaduz", k: "EU", t: 3, note: "Vaduz lies on the River Rhine." },

  // ---- Asia ----
  { n: "Japan", c: "Tokyo", k: "AS", t: 1, note: "Tokyo was known as Edo until 1868.", decoys: ["Osaka", "Kyoto"] },
  { n: "China", c: "Beijing", k: "AS", t: 1, note: "Beijing's name means 'northern capital'.", decoys: ["Shanghai"] },
  { n: "South Korea", c: "Seoul", k: "AS", t: 1, note: "Seoul is divided by the Han River.", decoys: ["Busan"] },
  { n: "North Korea", c: "Pyongyang", k: "AS", t: 2, note: "Pyongyang lies on the Taedong River." },
  { n: "Mongolia", c: "Ulaanbaatar", k: "AS", t: 2, note: "Ulaanbaatar is often described as the coldest national capital." },
  { n: "India", c: "New Delhi", k: "AS", t: 1, note: "New Delhi was inaugurated as the capital in 1931.", decoys: ["Mumbai", "Kolkata"] },
  { n: "Pakistan", c: "Islamabad", k: "AS", t: 2, note: "Islamabad was built as a planned capital in the 1960s, replacing Karachi.", decoys: ["Karachi"] },
  { n: "Bangladesh", c: "Dhaka", k: "AS", t: 2, note: "Dhaka lies on the Buriganga River." },
  { n: "Nepal", c: "Kathmandu", k: "AS", t: 2, note: "The Kathmandu Valley holds seven UNESCO-listed monument zones." },
  { n: "Bhutan", c: "Thimphu", k: "AS", t: 3 },
  { n: "Afghanistan", c: "Kabul", k: "AS", t: 2 },
  { n: "Thailand", c: "Bangkok", k: "AS", t: 1, note: "Bangkok lies on the Chao Phraya River.", decoys: ["Chiang Mai"] },
  { n: "Vietnam", c: "Hanoi", k: "AS", t: 1, note: "Hanoi lies on the Red River.", decoys: ["Ho Chi Minh City"] },
  { n: "Laos", c: "Vientiane", k: "AS", t: 3, note: "Vientiane sits on the Mekong, facing Thailand across the river." },
  { n: "Cambodia", c: "Phnom Penh", k: "AS", t: 2, note: "Phnom Penh lies where the Tonlé Sap River meets the Mekong." },
  { n: "Philippines", the: true, c: "Manila", k: "AS", t: 1, note: "Manila lies on Manila Bay on the island of Luzon.", decoys: ["Cebu City"] },
  { n: "Brunei", c: "Bandar Seri Begawan", k: "AS", t: 3 },
  { n: "Saudi Arabia", c: "Riyadh", k: "AS", t: 1, decoys: ["Jeddah"] },
  { n: "United Arab Emirates", the: true, c: "Abu Dhabi", k: "AS", t: 2, note: "Abu Dhabi is the capital; Dubai is a separate emirate.", decoys: ["Dubai"] },
  { n: "Qatar", c: "Doha", k: "AS", t: 2 },
  { n: "Bahrain", c: "Manama", k: "AS", t: 3 },
  { n: "Oman", c: "Muscat", k: "AS", t: 3 },
  { n: "Jordan", c: "Amman", k: "AS", t: 2 },
  { n: "Lebanon", c: "Beirut", k: "AS", t: 2 },
  { n: "Syria", c: "Damascus", k: "AS", t: 2, note: "Damascus is one of the oldest continuously inhabited cities in the world.", decoys: ["Aleppo"] },
  { n: "Iraq", c: "Baghdad", k: "AS", t: 2, note: "Baghdad lies on the River Tigris.", decoys: ["Basra"] },
  { n: "Türkiye (Turkey)", c: "Ankara", k: "AS", t: 1, x: true, note: "Ankara replaced Istanbul as the capital in 1923.", decoys: ["Istanbul"] },
  { n: "Uzbekistan", c: "Tashkent", k: "AS", t: 3, decoys: ["Samarkand"] },
  { n: "Kyrgyzstan", c: "Bishkek", k: "AS", t: 3 },
  { n: "Tajikistan", c: "Dushanbe", k: "AS", t: 3 },
  { n: "Turkmenistan", c: "Ashgabat", k: "AS", t: 3 },
  { n: "Georgia", c: "Tbilisi", k: "AS", t: 3, x: true },
  { n: "Armenia", c: "Yerevan", k: "AS", t: 3, x: true },
  { n: "Azerbaijan", c: "Baku", k: "AS", t: 3, x: true, note: "Baku lies on the shore of the Caspian Sea." },
  { n: "Maldives", the: true, c: "Malé", k: "AS", t: 3 },
  { n: "Timor-Leste", c: "Dili", k: "AS", t: 3, x: true },

  // ---- Africa ----
  { n: "Kenya", c: "Nairobi", k: "AF", t: 1, note: "Nairobi National Park lies within the city's limits.", decoys: ["Mombasa"] },
  { n: "Ethiopia", c: "Addis Ababa", k: "AF", t: 2, note: "Addis Ababa hosts the headquarters of the African Union." },
  { n: "Ghana", c: "Accra", k: "AF", t: 2, decoys: ["Kumasi"] },
  { n: "Morocco", c: "Rabat", k: "AF", t: 1, note: "Rabat is the capital, while Casablanca is the largest city.", decoys: ["Casablanca", "Marrakesh"] },
  { n: "Algeria", c: "Algiers", k: "AF", t: 2, decoys: ["Oran"] },
  { n: "Tunisia", c: "Tunis", k: "AF", t: 2, note: "The ruins of ancient Carthage lie in the suburbs of Tunis." },
  { n: "Senegal", c: "Dakar", k: "AF", t: 2, note: "Dakar sits on the Cap-Vert peninsula, the westernmost point of mainland Africa." },
  { n: "Mali", c: "Bamako", k: "AF", t: 3, note: "Bamako lies on the Niger River.", decoys: ["Timbuktu"] },
  { n: "Niger", c: "Niamey", k: "AF", t: 3, note: "Niamey lies on the Niger River." },
  { n: "Chad", c: "N'Djamena", k: "AF", t: 3 },
  { n: "Cameroon", c: "Yaoundé", k: "AF", t: 3, decoys: ["Douala"] },
  { n: "Gabon", c: "Libreville", k: "AF", t: 3 },
  { n: "Republic of the Congo", the: true, c: "Brazzaville", k: "AF", t: 3, note: "Brazzaville faces Kinshasa across the Congo River." },
  { n: "DR Congo", the: true, c: "Kinshasa", k: "AF", t: 2, note: "Kinshasa faces Brazzaville across the Congo River." },
  { n: "Angola", c: "Luanda", k: "AF", t: 2 },
  { n: "Zambia", c: "Lusaka", k: "AF", t: 3 },
  { n: "Zimbabwe", c: "Harare", k: "AF", t: 2 },
  { n: "Mozambique", c: "Maputo", k: "AF", t: 3 },
  { n: "Madagascar", c: "Antananarivo", k: "AF", t: 2 },
  { n: "Botswana", c: "Gaborone", k: "AF", t: 3 },
  { n: "Namibia", c: "Windhoek", k: "AF", t: 3 },
  { n: "Uganda", c: "Kampala", k: "AF", t: 2, note: "Kampala lies near the northern shore of Lake Victoria." },
  { n: "Rwanda", c: "Kigali", k: "AF", t: 2 },
  { n: "Somalia", c: "Mogadishu", k: "AF", t: 3 },
  { n: "Eritrea", c: "Asmara", k: "AF", t: 3, note: "Asmara's modernist architecture is a UNESCO World Heritage Site." },
  { n: "Mauritania", c: "Nouakchott", k: "AF", t: 3 },
  { n: "Guinea", c: "Conakry", k: "AF", t: 3 },
  { n: "Sierra Leone", c: "Freetown", k: "AF", t: 3 },
  { n: "Liberia", c: "Monrovia", k: "AF", t: 3, note: "Monrovia is named after US President James Monroe." },
  { n: "Burkina Faso", c: "Ouagadougou", k: "AF", t: 3 },
  { n: "Togo", c: "Lomé", k: "AF", t: 3 },
  { n: "Malawi", c: "Lilongwe", k: "AF", t: 3 },
  { n: "Lesotho", c: "Maseru", k: "AF", t: 3, note: "Lesotho is entirely surrounded by South Africa." },
  { n: "Mauritius", c: "Port Louis", k: "AF", t: 3 },
  { n: "The Gambia", c: "Banjul", k: "AF", t: 3, note: "Banjul sits on an island at the mouth of the Gambia River." },
  { n: "Central African Republic", the: true, c: "Bangui", k: "AF", t: 3, note: "Bangui lies on the Ubangi River." },

  // ---- North America (incl. Central America & Caribbean) ----
  { n: "United States", the: true, c: "Washington, D.C.", k: "NA", t: 1, note: "Washington, D.C. has been the US capital since 1800.", decoys: ["New York City"] },
  { n: "Canada", c: "Ottawa", k: "NA", t: 1, note: "Ottawa was chosen as the capital by Queen Victoria in 1857.", decoys: ["Toronto", "Montreal"] },
  { n: "Cuba", c: "Havana", k: "NA", t: 1, x: true, note: "Old Havana is a UNESCO World Heritage Site.", decoys: ["Santiago de Cuba"] },
  { n: "Jamaica", c: "Kingston", k: "NA", t: 2, x: true, decoys: ["Montego Bay"] },
  { n: "Haiti", c: "Port-au-Prince", k: "NA", t: 3, x: true },
  { n: "Dominican Republic", the: true, c: "Santo Domingo", k: "NA", t: 3, x: true, note: "Santo Domingo is the oldest continuously inhabited European-founded city in the Americas." },
  { n: "The Bahamas", c: "Nassau", k: "NA", t: 3, x: true },
  { n: "Honduras", c: "Tegucigalpa", k: "NA", t: 3, x: true },
  { n: "Nicaragua", c: "Managua", k: "NA", t: 3, x: true, note: "Managua lies on the shore of Lake Managua." },
  { n: "Costa Rica", c: "San José", k: "NA", t: 2, x: true },
  { n: "Barbados", c: "Bridgetown", k: "NA", t: 3, x: true },
  { n: "Trinidad and Tobago", c: "Port of Spain", k: "NA", t: 3, x: true },

  // ---- South America ----
  { n: "Brazil", c: "Brasília", k: "SA", t: 1, note: "Brasília was inaugurated as the capital in 1960, replacing Rio de Janeiro.", decoys: ["Rio de Janeiro", "São Paulo"] },
  { n: "Argentina", c: "Buenos Aires", k: "SA", t: 1, note: "Buenos Aires lies on the Río de la Plata estuary.", decoys: ["Córdoba"] },
  { n: "Chile", c: "Santiago", k: "SA", t: 1, note: "Santiago sits in a valley with the Andes rising to the east." },
  { n: "Peru", c: "Lima", k: "SA", t: 1, note: "Lima was founded by Francisco Pizarro in 1535." },
  { n: "Colombia", c: "Bogotá", k: "SA", t: 1, note: "Bogotá lies about 2,640 m up in the Andes.", decoys: ["Medellín"] },
  { n: "Venezuela", c: "Caracas", k: "SA", t: 2, decoys: ["Maracaibo"] },
  { n: "Ecuador", c: "Quito", k: "SA", t: 2, note: "Quito, about 2,850 m above sea level, is one of the highest capitals.", decoys: ["Guayaquil"] },
  { n: "Uruguay", c: "Montevideo", k: "SA", t: 2, note: "Montevideo lies on the Río de la Plata." },
  { n: "Paraguay", c: "Asunción", k: "SA", t: 2, note: "Asunción lies on the Paraguay River." },
  { n: "Guyana", c: "Georgetown", k: "SA", t: 3 },
  { n: "Suriname", c: "Paramaribo", k: "SA", t: 3 },

  // ---- Oceania ----
  { n: "Australia", c: "Canberra", k: "OC", t: 1, note: "Canberra was purpose-built as a compromise between rivals Sydney and Melbourne.", decoys: ["Sydney", "Melbourne"] },
  { n: "New Zealand", c: "Wellington", k: "OC", t: 1, note: "Wellington is the southernmost capital of a sovereign state.", decoys: ["Auckland"] },
  { n: "Fiji", c: "Suva", k: "OC", t: 2 },
  { n: "Papua New Guinea", c: "Port Moresby", k: "OC", t: 2 },
  { n: "Samoa", c: "Apia", k: "OC", t: 3 },
  { n: "Tonga", c: "Nukuʻalofa", k: "OC", t: 3 },
  { n: "Vanuatu", c: "Port Vila", k: "OC", t: 3 },
  { n: "Solomon Islands", the: true, c: "Honiara", k: "OC", t: 3 },

  // ---- Name-only (no capital questions; used for landmark / continent options) ----
  { n: "Egypt", k: "AF", t: 1, x: true },
  { n: "Mexico", k: "NA", t: 1 },
  { n: "Indonesia", k: "AS", t: 2, x: true },
  { n: "Guatemala", k: "NA", t: 2, x: true },
  { n: "Iran", k: "AS", t: 2 },
  { n: "South Africa", k: "AF", t: 1 },
  { n: "Switzerland", k: "EU", t: 1 },
  { n: "Netherlands", the: true, k: "EU", t: 1 },
  { n: "Tanzania", k: "AF", t: 2 },
  { n: "Malaysia", k: "AS", t: 2 },
  { n: "Bolivia", k: "SA", t: 2 },
];

export interface Landmark {
  name: string;
  /** Country name; must match a COUNTRIES entry. */
  country: string;
  t: Tier;
  fact: string;
  /** Countries that must never appear as wrong options (could confuse). */
  avoid?: string[];
}

export const LANDMARKS: Landmark[] = [
  { name: "Machu Picchu", country: "Peru", t: 1, fact: "This 15th-century Inca citadel sits high in the Andes above the Urubamba valley.", avoid: ["Bolivia"] },
  { name: "the Great Pyramid of Giza", country: "Egypt", t: 1, fact: "Built for the pharaoh Khufu about 4,500 years ago, it is the only one of the Seven Wonders of the Ancient World still largely intact." },
  { name: "the Taj Mahal", country: "India", t: 1, fact: "The Taj Mahal is a white marble mausoleum in Agra, built by the Mughal emperor Shah Jahan in memory of his wife Mumtaz Mahal." },
  { name: "the Colosseum", country: "Italy", t: 1, fact: "Rome's great amphitheatre was completed in 80 AD and could hold tens of thousands of spectators." },
  { name: "the Eiffel Tower", country: "France", t: 1, fact: "Built for the 1889 World's Fair in Paris, it was the world's tallest structure until 1930." },
  { name: "Petra", country: "Jordan", t: 2, fact: "The Nabataeans carved this city's tombs and temples into rose-coloured sandstone cliffs." },
  { name: "Angkor Wat", country: "Cambodia", t: 2, fact: "Built in the 12th century, it is one of the largest religious monuments in the world." },
  { name: "Chichén Itzá", country: "Mexico", t: 1, fact: "Chichén Itzá was a great Maya city on the Yucatán Peninsula, famous for its stepped pyramid, El Castillo.", avoid: ["Guatemala"] },
  { name: "the Great Wall", country: "China", t: 1, fact: "The Great Wall was built and rebuilt over many centuries; its best-preserved sections mostly date from the Ming dynasty.", avoid: ["Mongolia"] },
  { name: "Stonehenge", country: "United Kingdom", t: 1, fact: "This prehistoric stone circle on Salisbury Plain in England was built in stages from about 3000 BC.", avoid: ["Ireland"] },
  { name: "the Acropolis of Athens", country: "Greece", t: 1, fact: "It is crowned by the Parthenon, a temple to the goddess Athena completed in the 5th century BC." },
  { name: "the Christ the Redeemer statue", country: "Brazil", t: 1, fact: "The statue stands on Corcovado mountain above Rio de Janeiro and was completed in 1931." },
  { name: "the Sydney Opera House", country: "Australia", t: 1, fact: "Designed by Danish architect Jørn Utzon, it opened in 1973." },
  { name: "the Statue of Liberty", country: "United States", t: 1, fact: "A gift from the people of France, it was dedicated in New York Harbor in 1886." },
  { name: "the Alhambra", country: "Spain", t: 2, fact: "This palace and fortress complex in Granada was built mainly by the Nasrid rulers of al-Andalus.", avoid: ["Portugal", "Morocco"] },
  { name: "the Sagrada Família", country: "Spain", t: 1, fact: "Construction of Antoni Gaudí's basilica in Barcelona began in 1882." },
  { name: "the Leaning Tower of Pisa", country: "Italy", t: 1, fact: "The bell tower began to tilt during its construction in the 12th century because of soft ground." },
  { name: "Neuschwanstein Castle", country: "Germany", t: 2, fact: "This 19th-century castle in Bavaria was built for King Ludwig II.", avoid: ["Austria"] },
  { name: "the Brandenburg Gate", country: "Germany", t: 2, fact: "This neoclassical gate in Berlin was completed in 1791." },
  { name: "Saint Basil's Cathedral", country: "Russia", t: 1, fact: "Its colourful onion domes rise over Red Square in Moscow; it was built in the 16th century." },
  { name: "Hagia Sophia", country: "Türkiye (Turkey)", t: 2, fact: "Hagia Sophia was completed in 537 AD in Constantinople, today's Istanbul.", avoid: ["Greece"] },
  { name: "Mount Rushmore", country: "United States", t: 2, fact: "The faces of four US presidents are carved into granite in South Dakota's Black Hills." },
  { name: "the moai statues of Easter Island (Rapa Nui)", country: "Chile", t: 2, fact: "Hundreds of monolithic statues were carved by the Rapa Nui people on this remote Pacific island." },
  { name: "Borobudur", country: "Indonesia", t: 3, fact: "This 9th-century Buddhist temple on the island of Java is one of the largest Buddhist monuments in the world.", avoid: ["Malaysia"] },
  { name: "the Forbidden City", country: "China", t: 1, fact: "It was the imperial palace in Beijing for the Ming and Qing emperors." },
  { name: "the Terracotta Army", country: "China", t: 2, fact: "Thousands of life-size clay soldiers were buried with China's first emperor, Qin Shi Huang, near Xi'an." },
  { name: "Himeji Castle", country: "Japan", t: 3, fact: "Famous for its brilliant white walls, it is one of the few Japanese castles surviving in original form." },
  { name: "Kinkaku-ji (the Golden Pavilion)", country: "Japan", t: 2, fact: "This Zen temple in Kyoto has its top two floors covered in gold leaf." },
  { name: "the Tower of London", country: "United Kingdom", t: 1, fact: "Founded after the Norman Conquest of 1066, it houses the Crown Jewels." },
  { name: "the Golden Gate Bridge", country: "United States", t: 1, fact: "Opened in 1937, it spans the strait at the entrance to San Francisco Bay.", avoid: ["Canada"] },
  { name: "the CN Tower", country: "Canada", t: 2, fact: "Toronto's 553-metre communications tower was completed in 1976.", avoid: ["United States"] },
  { name: "Table Mountain", country: "South Africa", t: 2, fact: "This flat-topped mountain overlooks the city of Cape Town." },
  { name: "Mont-Saint-Michel", country: "France", t: 2, fact: "Mont-Saint-Michel is a tidal island off the coast of Normandy, topped by a medieval abbey." },
  { name: "the Palace of Versailles", country: "France", t: 1, fact: "Versailles was Louis XIV's royal residence; the treaty ending the First World War was signed in its Hall of Mirrors in 1919." },
  { name: "Schönbrunn Palace", country: "Austria", t: 3, fact: "This palace in Vienna was the Habsburgs' summer residence.", avoid: ["Germany"] },
  { name: "the Charles Bridge", country: "Czech Republic", t: 3, fact: "This stone bridge across the Vltava in Prague was begun in 1357.", avoid: ["Slovakia"] },
  { name: "the Atomium", country: "Belgium", t: 3, fact: "Built for the 1958 World's Fair in Brussels, it is shaped like an iron crystal magnified 165 billion times." },
  { name: "the Little Mermaid statue", country: "Denmark", t: 2, fact: "This bronze statue in Copenhagen, unveiled in 1913, is based on Hans Christian Andersen's fairy tale." },
  { name: "Ha Long Bay", country: "Vietnam", t: 2, fact: "Thousands of limestone islands and islets rise from the Gulf of Tonkin." },
  { name: "Teotihuacan", country: "Mexico", t: 2, fact: "This ancient city near Mexico City is home to the Pyramids of the Sun and the Moon.", avoid: ["Guatemala"] },
  { name: "Tikal", country: "Guatemala", t: 3, fact: "Tikal was one of the largest ancient Maya cities, deep in the rainforest of northern Guatemala.", avoid: ["Mexico", "Honduras"] },
  { name: "the Great Mosque of Djenné", country: "Mali", t: 3, fact: "It is often described as the largest mud-brick building in the world." },
  { name: "Abu Simbel", country: "Egypt", t: 2, fact: "These two rock-cut temples of Ramesses II were moved in the 1960s to escape the rising waters of Lake Nasser.", avoid: ["Sudan"] },
  { name: "Uluru", country: "Australia", t: 2, fact: "This huge sandstone monolith in the Northern Territory is sacred to the Anangu people." },
  { name: "the Cliffs of Moher", country: "Ireland", t: 2, fact: "These sea cliffs rise above the Atlantic in County Clare.", avoid: ["United Kingdom"] },
  { name: "the rock-hewn churches of Lalibela", country: "Ethiopia", t: 3, fact: "These medieval churches were carved downward out of solid rock.", avoid: ["Eritrea"] },
  { name: "Persepolis", country: "Iran", t: 3, fact: "The ceremonial capital of the Achaemenid Persian Empire was founded by Darius I.", avoid: ["Iraq"] },
  { name: "Wat Arun (the Temple of Dawn)", country: "Thailand", t: 3, fact: "This temple stands on the bank of the Chao Phraya River in Bangkok.", avoid: ["Laos", "Cambodia"] },
  { name: "the Banaue Rice Terraces", country: "Philippines", t: 3, fact: "These terraces were carved by hand into the mountains of Ifugao province." },
  { name: "Edinburgh Castle", country: "United Kingdom", t: 2, fact: "It stands on Castle Rock, the plug of an extinct volcano, in the Scottish capital.", avoid: ["Ireland"] },
  { name: "the Galápagos Islands", country: "Ecuador", t: 2, fact: "The wildlife of these volcanic islands helped inspire Charles Darwin's ideas on evolution." },
  { name: "Great Zimbabwe", country: "Zimbabwe", t: 3, fact: "This ruined medieval stone city gave its name to the modern country.", avoid: ["Mozambique"] },
  { name: "Plitvice Lakes", country: "Croatia", t: 3, fact: "Plitvice is a chain of terraced lakes linked by waterfalls, protected as a national park.", avoid: ["Slovenia", "Bosnia and Herzegovina"] },
  { name: "Hallgrímskirkja church", country: "Iceland", t: 3, fact: "This tall church in Reykjavík was designed to resemble basalt lava columns." },
  { name: "Milford Sound", country: "New Zealand", t: 2, fact: "This fiord in Fiordland National Park is famous for its sheer cliffs and waterfalls.", avoid: ["Australia"] },
  { name: "Bran Castle", country: "Romania", t: 3, fact: "This castle in Transylvania is often linked to the Dracula legend.", avoid: ["Hungary", "Moldova"] },
];

export type PhysCat = "ocean" | "river" | "mountain" | "desert" | "lake" | "continent";

export interface PhysFact {
  id: string;
  cat: PhysCat;
  t: Tier;
  /** Question text; **bold** marks the subject. */
  q: string;
  a: string;
  /** Wrong answers (all verified wrong). At least 3. */
  d: string[];
  fact: string;
}

const OCEANS = ["Pacific Ocean", "Atlantic Ocean", "Indian Ocean", "Southern Ocean", "Arctic Ocean"];
const others = (list: string[], a: string) => list.filter((x) => x !== a);

export const PHYSICAL: PhysFact[] = [
  // ---- Oceans & seas ----
  { id: "o-largest", cat: "ocean", t: 1, q: "Which is the **largest ocean** on Earth?", a: "Pacific Ocean", d: others(OCEANS, "Pacific Ocean"), fact: "The Pacific covers about a third of Earth's surface, more than all the land combined." },
  { id: "o-smallest", cat: "ocean", t: 2, q: "Which is the **smallest** of the five oceans?", a: "Arctic Ocean", d: others(OCEANS, "Arctic Ocean"), fact: "The Arctic is the smallest and shallowest of the five oceans." },
  { id: "o-southern", cat: "ocean", t: 1, q: "Which ocean **surrounds Antarctica**?", a: "Southern Ocean", d: others(OCEANS, "Southern Ocean"), fact: "The Southern Ocean's Antarctic Circumpolar Current flows all the way around Antarctica." },
  { id: "o-indian", cat: "ocean", t: 1, q: "Which ocean lies **between Africa and Australia**?", a: "Indian Ocean", d: others(OCEANS, "Indian Ocean"), fact: "The Indian Ocean is the third-largest of the five oceans." },
  { id: "o-atlantic", cat: "ocean", t: 1, q: "Which ocean separates **the Americas from Europe and Africa**?", a: "Atlantic Ocean", d: others(OCEANS, "Atlantic Ocean"), fact: "The Atlantic is the second-largest ocean; the Mid-Atlantic Ridge runs down its middle." },
  { id: "o-mariana", cat: "ocean", t: 2, q: "The **Challenger Deep**, the deepest known point of the oceans, lies in which trench?", a: "Mariana Trench", d: ["Puerto Rico Trench", "Java Trench", "Tonga Trench", "Peru–Chile Trench", "Aleutian Trench"], fact: "The Challenger Deep in the western Pacific is nearly 11 km below sea level." },
  { id: "o-gibraltar", cat: "ocean", t: 2, q: "Which strait connects the **Mediterranean Sea to the Atlantic Ocean**?", a: "Strait of Gibraltar", d: ["Strait of Hormuz", "Bosporus", "Strait of Malacca", "Bering Strait", "Strait of Dover"], fact: "At its narrowest the Strait of Gibraltar is less than 15 km wide." },
  { id: "o-suez", cat: "ocean", t: 2, q: "The **Suez Canal** links the Mediterranean Sea with which sea?", a: "Red Sea", d: ["Black Sea", "Arabian Sea", "Caspian Sea", "Aegean Sea", "Dead Sea"], fact: "The Suez Canal opened in 1869, giving ships a short cut between Europe and Asia." },
  { id: "o-panama", cat: "ocean", t: 1, q: "The **Panama Canal** links the Atlantic with which ocean?", a: "Pacific Ocean", d: ["Indian Ocean", "Arctic Ocean", "Southern Ocean"], fact: "The Panama Canal opened in 1914 and uses locks to lift ships across the isthmus." },
  { id: "o-black", cat: "ocean", t: 2, q: "Which sea is bordered by **Ukraine, Romania, Bulgaria, Türkiye and Georgia**?", a: "Black Sea", d: ["Caspian Sea", "Baltic Sea", "Aegean Sea", "Adriatic Sea", "North Sea"], fact: "The Bosporus and Dardanelles straits link the Black Sea, via the Sea of Marmara, to the Mediterranean." },
  { id: "o-adriatic", cat: "ocean", t: 3, q: "Which sea separates the **east coast of Italy from Croatia**?", a: "Adriatic Sea", d: ["Tyrrhenian Sea", "Aegean Sea", "Ligurian Sea", "Black Sea", "Baltic Sea"], fact: "Venice lies near the northern end of the Adriatic Sea." },
  { id: "o-baltic", cat: "ocean", t: 2, q: "Which sea is bordered by **Sweden, Finland, Estonia, Latvia and Lithuania**?", a: "Baltic Sea", d: ["North Sea", "Norwegian Sea", "Barents Sea", "Black Sea", "White Sea"], fact: "The Baltic is brackish: much less salty than the open ocean." },
  { id: "o-bering", cat: "ocean", t: 2, q: "The **Bering Strait** separates Asia from which continent?", a: "North America", d: ["Europe", "South America", "Antarctica", "Africa", "Australia"], fact: "At its narrowest the Bering Strait is only about 82 km wide." },

  // ---- Rivers & waterfalls ----
  { id: "r-nile", cat: "river", t: 1, q: "What is the **longest river in Africa**?", a: "Nile", d: ["Congo", "Niger", "Zambezi", "Orange", "Limpopo"], fact: "The Nile flows north through Egypt to the Mediterranean Sea." },
  { id: "r-amazon-vol", cat: "river", t: 1, q: "Which river **carries more water** than any other river on Earth?", a: "Amazon", d: ["Nile", "Mississippi", "Yangtze", "Danube", "Volga"], fact: "The Amazon discharges more water into the sea than any other river." },
  { id: "r-amazon-mouth", cat: "river", t: 2, q: "Into which ocean does the **Amazon River** flow?", a: "Atlantic Ocean", d: ["Pacific Ocean", "Indian Ocean", "Arctic Ocean", "Southern Ocean"], fact: "The Amazon reaches the Atlantic on the north coast of Brazil." },
  { id: "r-volga", cat: "river", t: 2, q: "What is the **longest river in Europe**?", a: "Volga", d: ["Danube", "Rhine", "Loire", "Elbe", "Vistula"], fact: "The Volga flows through Russia into the Caspian Sea." },
  { id: "r-yangtze", cat: "river", t: 2, q: "What is the **longest river in Asia**?", a: "Yangtze", d: ["Mekong", "Ganges", "Yellow River", "Indus", "Euphrates"], fact: "The Yangtze is about 6,300 km long; the Three Gorges Dam spans it." },
  { id: "r-murray", cat: "river", t: 3, q: "What is the **longest river in Australia**?", a: "Murray", d: ["Swan", "Yarra", "Fitzroy", "Derwent", "Burdekin"], fact: "The Murray forms much of the border between New South Wales and Victoria." },
  { id: "r-tigris", cat: "river", t: 2, q: "Which river flows through **Baghdad**?", a: "Tigris", d: ["Jordan", "Indus", "Nile", "Oxus", "Ganges"], fact: "The Tigris and Euphrates framed ancient Mesopotamia." },
  { id: "r-danube-sea", cat: "river", t: 2, q: "Into which sea does the **Danube** flow?", a: "Black Sea", d: ["North Sea", "Baltic Sea", "Adriatic Sea", "Caspian Sea", "Aegean Sea"], fact: "The Danube flows through or along ten countries, more than any other river." },
  { id: "r-danube-cities", cat: "river", t: 2, q: "Which river flows through **Vienna, Budapest and Belgrade**?", a: "Danube", d: ["Rhine", "Elbe", "Vistula", "Dnipro", "Rhône"], fact: "The Danube passes four national capitals: Vienna, Bratislava, Budapest and Belgrade." },
  { id: "r-ganges", cat: "river", t: 3, q: "The **Ganges** empties into which body of water?", a: "Bay of Bengal", d: ["Arabian Sea", "Persian Gulf", "South China Sea", "Red Sea", "Gulf of Aden"], fact: "With the Brahmaputra, the Ganges forms the world's largest river delta." },
  { id: "r-mekong", cat: "river", t: 3, q: "Which river forms much of the **border between Laos and Thailand**?", a: "Mekong", d: ["Irrawaddy", "Chao Phraya", "Red River", "Salween", "Ganges"], fact: "The Mekong rises on the Tibetan Plateau and reaches the sea in southern Vietnam." },
  { id: "r-rhine", cat: "river", t: 3, q: "Into which sea does the **Rhine** flow?", a: "North Sea", d: ["Baltic Sea", "Black Sea", "Mediterranean Sea", "Adriatic Sea", "Norwegian Sea"], fact: "The Rhine reaches the North Sea through a delta in the Netherlands." },
  { id: "r-seine", cat: "river", t: 1, q: "Which river flows through **Paris**?", a: "Seine", d: ["Loire", "Rhône", "Thames", "Rhine", "Garonne"], fact: "The Seine flows through Paris and reaches the English Channel at Le Havre." },
  { id: "r-thames", cat: "river", t: 1, q: "Which river flows through **London**?", a: "Thames", d: ["Severn", "Seine", "Mersey", "Tyne", "Shannon"], fact: "The Thames flows east through London to the North Sea." },
  { id: "r-tiber", cat: "river", t: 2, q: "Which river flows through **Rome**?", a: "Tiber", d: ["Po", "Arno", "Danube", "Seine", "Ebro"], fact: "Ancient Rome grew up on the banks of the Tiber." },
  { id: "r-zambezi", cat: "river", t: 2, q: "**Victoria Falls** is on which river?", a: "Zambezi", d: ["Nile", "Congo", "Limpopo", "Niger", "Orange"], fact: "Its local name, Mosi-oa-Tunya, means 'the smoke that thunders'." },
  { id: "r-niagara", cat: "river", t: 1, q: "**Niagara Falls** lies on the border between the United States and which country?", a: "Canada", d: ["Mexico", "Cuba", "Greenland", "Guatemala"], fact: "Niagara Falls is made up of three waterfalls on the Niagara River." },
  { id: "r-angel", cat: "river", t: 2, q: "**Angel Falls**, the world's highest uninterrupted waterfall, is in which country?", a: "Venezuela", d: ["Brazil", "Colombia", "Peru", "Argentina", "Guyana"], fact: "Angel Falls plunges about 979 m from the edge of a tabletop mountain." },
  { id: "r-riogrande", cat: "river", t: 2, q: "The **Rio Grande** forms part of the border between the United States and which country?", a: "Mexico", d: ["Canada", "Cuba", "Guatemala", "Honduras"], fact: "In Mexico the river is known as the Río Bravo del Norte." },
  { id: "r-yellow", cat: "river", t: 2, q: "The **Yellow River (Huang He)** flows through which country?", a: "China", d: ["Japan", "India", "Vietnam", "South Korea", "Thailand"], fact: "It takes its name from the yellow silt it carries." },

  // ---- Mountains ----
  { id: "m-everest", cat: "mountain", t: 1, q: "What is the **highest mountain in Asia** (and the world)?", a: "Mount Everest", d: ["K2", "Kangchenjunga", "Lhotse", "Makalu", "Mount Fuji"], fact: "Everest stands about 8,849 m above sea level on the Nepal–China border." },
  { id: "m-kilimanjaro", cat: "mountain", t: 1, q: "What is the **highest mountain in Africa**?", a: "Mount Kilimanjaro", d: ["Mount Kenya", "Mount Stanley", "Ras Dashen", "Mount Cameroon", "Mount Meru"], fact: "Kilimanjaro, about 5,895 m high, is a dormant volcano in Tanzania." },
  { id: "m-aconcagua", cat: "mountain", t: 2, q: "What is the **highest mountain in South America**?", a: "Aconcagua", d: ["Chimborazo", "Huascarán", "Ojos del Salado", "Cotopaxi", "Illimani"], fact: "Aconcagua, about 6,961 m, in Argentina, is the highest peak outside Asia." },
  { id: "m-logan", cat: "mountain", t: 3, q: "What is the **highest mountain in Canada**?", a: "Mount Logan", d: ["Mount Robson", "Mount Waddington", "Mount Columbia", "Mount Assiniboine", "Mount Edziza"], fact: "Mount Logan, in Yukon, rises to about 5,959 m." },
  { id: "m-vinson", cat: "mountain", t: 3, q: "What is the **highest mountain in Antarctica**?", a: "Mount Vinson", d: ["Mount Erebus", "Mount Kirkpatrick", "Mount Markham", "Mount Jackson", "Mount Terror"], fact: "Mount Vinson, about 4,892 m, is in the Ellsworth Mountains." },
  { id: "m-kosciuszko", cat: "mountain", t: 2, q: "What is the **highest mountain on mainland Australia**?", a: "Mount Kosciuszko", d: ["Mount Bogong", "Mount Ossa", "Mount Buller", "Mount Feathertop", "Mount Wellington"], fact: "Mount Kosciuszko, 2,228 m, is in the Snowy Mountains of New South Wales." },
  { id: "m-montblanc", cat: "mountain", t: 2, q: "What is the **highest mountain in the Alps**?", a: "Mont Blanc", d: ["Matterhorn", "Eiger", "Jungfrau", "Grossglockner", "Zugspitze"], fact: "Mont Blanc, around 4,800 m high, sits on the border of France and Italy." },
  { id: "m-k2", cat: "mountain", t: 2, q: "Which is the **second-highest mountain** on Earth?", a: "K2", d: ["Kangchenjunga", "Lhotse", "Makalu", "Annapurna", "Cho Oyu"], fact: "K2, about 8,611 m, stands on the China–Pakistan border in the Karakoram range." },
  { id: "m-fuji", cat: "mountain", t: 1, q: "What is the **highest mountain in Japan**?", a: "Mount Fuji", d: ["Mount Kita", "Mount Aso", "Mount Ontake", "Mount Hotaka", "Mount Yari"], fact: "Mount Fuji, about 3,776 m, is an active volcano that last erupted in 1707." },
  { id: "m-andes", cat: "mountain", t: 1, q: "What is the **longest mountain range on any continent**?", a: "Andes", d: ["Rocky Mountains", "Himalayas", "Ural Mountains", "Alps", "Atlas Mountains"], fact: "The Andes run about 7,000 km along the western side of South America." },
  { id: "m-urals", cat: "mountain", t: 2, q: "Which mountain range in Russia is traditionally used to mark the **boundary between Europe and Asia**?", a: "Ural Mountains", d: ["Carpathians", "Alps", "Apennines", "Pyrenees", "Balkan Mountains"], fact: "The Urals run about 2,500 km south from the Arctic coast." },
  { id: "m-pyrenees", cat: "mountain", t: 2, q: "Which mountain range forms the natural **border between France and Spain**?", a: "Pyrenees", d: ["Alps", "Apennines", "Carpathians", "Dolomites", "Vosges"], fact: "The small country of Andorra sits high in the Pyrenees." },
  { id: "m-himalaya", cat: "mountain", t: 1, q: "**Mount Everest** is part of which mountain range?", a: "Himalayas", d: ["Karakoram", "Hindu Kush", "Tian Shan", "Pamirs", "Andes"], fact: "The Himalayas contain most of the world's 8,000-metre peaks." },
  { id: "m-atlas", cat: "mountain", t: 2, q: "Which mountain range stretches across **Morocco, Algeria and Tunisia**?", a: "Atlas Mountains", d: ["Drakensberg", "Rwenzori Mountains", "Tibesti Mountains", "Ethiopian Highlands", "Zagros Mountains"], fact: "The Atlas Mountains separate the Mediterranean and Atlantic coasts from the Sahara." },
  { id: "m-rockies", cat: "mountain", t: 1, q: "Which major mountain range runs from **western Canada through the western United States**?", a: "Rocky Mountains", d: ["Appalachian Mountains", "Andes", "Alps", "Ural Mountains", "Atlas Mountains"], fact: "The Rocky Mountains stretch for more than 4,800 km." },
  { id: "m-appalachian", cat: "mountain", t: 2, q: "Which mountain range runs along the **eastern side of North America**?", a: "Appalachian Mountains", d: ["Rocky Mountains", "Sierra Nevada", "Cascade Range", "Brooks Range", "Andes"], fact: "The Appalachians are among the oldest mountains on Earth, formed hundreds of millions of years ago." },

  // ---- Deserts ----
  { id: "d-sahara", cat: "desert", t: 1, q: "What is the **largest hot desert** in the world?", a: "Sahara", d: ["Gobi", "Kalahari", "Atacama", "Mojave", "Namib"], fact: "The Sahara covers about 9 million km² of North Africa." },
  { id: "d-antarctic", cat: "desert", t: 2, q: "Counting cold deserts too, what is the **largest desert on Earth**?", a: "Antarctic Desert", d: ["Sahara", "Gobi", "Arabian Desert", "Kalahari", "Great Victoria Desert"], fact: "Deserts are defined by very low precipitation, not heat, so icy Antarctica counts." },
  { id: "d-atacama", cat: "desert", t: 1, q: "Which is the **driest non-polar desert** in the world?", a: "Atacama", d: ["Sahara", "Gobi", "Mojave", "Kalahari", "Thar"], fact: "Some weather stations in Chile's Atacama have rarely, if ever, recorded rain." },
  { id: "d-gobi", cat: "desert", t: 2, q: "The **Gobi Desert** stretches across Mongolia and which other country?", a: "China", d: ["Pakistan", "Kazakhstan", "India", "Afghanistan", "Nepal"], fact: "Many dinosaur fossils, including eggs, have been found in the Gobi." },
  { id: "d-kalahari", cat: "desert", t: 2, q: "Which desert covers much of **Botswana**?", a: "Kalahari", d: ["Sahara", "Namib", "Gobi", "Atacama", "Thar"], fact: "The Kalahari also extends into Namibia and South Africa." },
  { id: "d-namib", cat: "desert", t: 3, q: "Which coastal desert gives its name to **Namibia**?", a: "Namib", d: ["Kalahari", "Sahara", "Karoo", "Danakil", "Atacama"], fact: "The Namib is often called the oldest desert on Earth." },
  { id: "d-arabian", cat: "desert", t: 3, q: "The **Rub' al Khali (Empty Quarter)** is part of which desert?", a: "Arabian Desert", d: ["Sahara", "Thar", "Gobi", "Karakum", "Taklamakan"], fact: "The Rub' al Khali is one of the largest continuous sand deserts in the world." },
  { id: "d-thar", cat: "desert", t: 2, q: "The **Thar Desert** lies in India and which other country?", a: "Pakistan", d: ["Nepal", "Bangladesh", "China", "Afghanistan", "Iran"], fact: "The Thar is also known as the Great Indian Desert." },
  { id: "d-mojave", cat: "desert", t: 2, q: "**Death Valley** in the United States lies in which desert?", a: "Mojave", d: ["Sonoran", "Chihuahuan", "Atacama", "Gobi", "Great Basin"], fact: "Death Valley's Badwater Basin, about 86 m below sea level, is the lowest point in North America." },
  { id: "d-gvd", cat: "desert", t: 3, q: "What is the **largest desert in Australia**?", a: "Great Victoria Desert", d: ["Simpson Desert", "Gibson Desert", "Tanami Desert", "Great Sandy Desert", "Strzelecki Desert"], fact: "The Great Victoria Desert stretches across Western Australia and South Australia." },
  { id: "d-taklamakan", cat: "desert", t: 3, q: "The **Taklamakan Desert** is in which country?", a: "China", d: ["Mongolia", "India", "Iran", "Saudi Arabia", "Egypt"], fact: "The Taklamakan fills the Tarim Basin in north-west China." },
  { id: "d-patagonian", cat: "desert", t: 3, q: "Which desert covers much of **southern Argentina**?", a: "Patagonian Desert", d: ["Sechura Desert", "Mojave", "Sonoran Desert", "Chihuahuan Desert", "Kalahari"], fact: "The Patagonian Desert is a cold desert in the rain shadow of the Andes." },

  // ---- Lakes ----
  { id: "l-caspian", cat: "lake", t: 2, q: "What is the **largest inland body of water** on Earth?", a: "Caspian Sea", d: ["Lake Superior", "Lake Victoria", "Lake Baikal", "Dead Sea", "Lake Tanganyika"], fact: "Despite its name, the Caspian Sea is landlocked and bordered by five countries." },
  { id: "l-baikal-deep", cat: "lake", t: 2, q: "What is the **deepest lake** in the world?", a: "Lake Baikal", d: ["Lake Superior", "Lake Victoria", "Lake Titicaca", "Lake Geneva", "Great Salt Lake"], fact: "Lake Baikal is about 1,640 m deep and holds roughly a fifth of the world's unfrozen surface fresh water." },
  { id: "l-baikal-country", cat: "lake", t: 3, q: "**Lake Baikal** is in which country?", a: "Russia", d: ["Sweden", "China", "Finland", "Canada", "Norway"], fact: "Baikal, in Siberia, is thought to be one of the oldest lakes on Earth." },
  { id: "l-victoria", cat: "lake", t: 1, q: "What is the **largest lake in Africa**?", a: "Lake Victoria", d: ["Lake Tanganyika", "Lake Malawi", "Lake Chad", "Lake Turkana", "Lake Tana"], fact: "Lake Victoria is a major source of the White Nile." },
  { id: "l-victoria-tz", cat: "lake", t: 3, q: "**Lake Victoria** is shared by Uganda, Kenya and which other country?", a: "Tanzania", d: ["Ethiopia", "Rwanda", "Somalia", "Malawi", "Zambia"], fact: "Tanzania holds the largest share of Lake Victoria's area." },
  { id: "l-titicaca", cat: "lake", t: 2, q: "**Lake Titicaca** lies on the border of Peru and which other country?", a: "Bolivia", d: ["Chile", "Ecuador", "Colombia", "Argentina", "Brazil"], fact: "At about 3,800 m, Titicaca is often described as the highest navigable lake in the world." },
  { id: "l-michigan", cat: "lake", t: 2, q: "Which of the Great Lakes lies **entirely within the United States**?", a: "Lake Michigan", d: ["Lake Superior", "Lake Huron", "Lake Erie", "Lake Ontario"], fact: "The other four Great Lakes are shared between the United States and Canada." },
  { id: "l-superior", cat: "lake", t: 1, q: "Which is the **largest of the five Great Lakes**?", a: "Lake Superior", d: ["Lake Michigan", "Lake Huron", "Lake Erie", "Lake Ontario"], fact: "Lake Superior is the largest of the Great Lakes by both area and volume." },
  { id: "l-geneva", cat: "lake", t: 2, q: "**Lake Geneva** is shared by Switzerland and which other country?", a: "France", d: ["Italy", "Germany", "Austria", "Liechtenstein", "Belgium"], fact: "Crescent-shaped Lake Geneva is also known as Lac Léman." },
  { id: "l-tana", cat: "lake", t: 3, q: "The **Blue Nile** flows out of which lake?", a: "Lake Tana", d: ["Lake Victoria", "Lake Turkana", "Lake Chad", "Lake Malawi", "Lake Nasser"], fact: "Lake Tana is in Ethiopia; the Blue Nile joins the White Nile at Khartoum." },
  { id: "l-deadsea", cat: "lake", t: 1, q: "The shores of which lake are the **lowest land on Earth**?", a: "Dead Sea", d: ["Caspian Sea", "Lake Baikal", "Great Salt Lake", "Lake Titicaca", "Lake Victoria"], fact: "The Dead Sea's shores lie more than 400 m below sea level." },
  { id: "l-saltlake", cat: "lake", t: 2, q: "The **Great Salt Lake** is in which US state?", a: "Utah", d: ["Nevada", "Arizona", "Idaho", "Colorado", "Wyoming"], fact: "It is the largest saltwater lake in the Western Hemisphere." },
  { id: "l-ladoga", cat: "lake", t: 3, q: "What is the **largest lake entirely in Europe**?", a: "Lake Ladoga", d: ["Lake Onega", "Lake Vänern", "Lake Geneva", "Lake Balaton", "Lake Constance"], fact: "Lake Ladoga lies in north-west Russia, near Saint Petersburg." },

  // ---- Continents ----
  { id: "c-largest", cat: "continent", t: 1, q: "Which is the **largest continent** by area?", a: "Asia", d: ["Africa", "North America", "Europe", "Antarctica", "South America"], fact: "Asia covers about 30% of Earth's land area." },
  { id: "c-smallest", cat: "continent", t: 1, q: "Which is the **smallest continent**?", a: "Australia", d: ["Europe", "Antarctica", "South America", "Africa"], fact: "Australia is the smallest continent and the only one occupied by a single country." },
  { id: "c-sahara", cat: "continent", t: 1, q: "The **Sahara Desert** is on which continent?", a: "Africa", d: ["Asia", "South America", "Australia", "Europe"], fact: "The Sahara stretches from the Atlantic coast to the Red Sea." },
  { id: "c-andes", cat: "continent", t: 1, q: "The **Andes** mountains are on which continent?", a: "South America", d: ["North America", "Asia", "Africa", "Europe"], fact: "The Andes pass through seven countries, from Venezuela to Argentina and Chile." },
];
