'use strict';
// Well-known UK shops and companies, so payments to them get a spending category without a rule of your own.
// Your own rules (Money → Rules, or "always put … in …") come first; these only fill in what's left with no category.
// Each pattern is checked against the whole description, as a word (so "BP" doesn't match "BPX"). Order matters:
// "SHELL ENERGY" is energy and "TESCO MOBILE" a phone bill, and a supermarket's petrol station ("TESCO PFS", "ASDA PETROL") is fuel,
// so energy, phones and fuel are checked before groceries.
// The category is found by its standard name; if you've renamed or removed it, that shop is left alone.

const W = (s) => new RegExp(`(^|[^a-z0-9])(${s})([^a-z0-9]|$)`, 'i');
const SHOPS = [
  ['Energy', W("octopus energy|british gas|edf energy|edf|e\\.on|eon next|ovo energy|ovo|scottish power|so energy|utility warehouse|shell energy")],
  ['Phone and internet', W("o2|vodafone|giffgaff|bt group|bt broadband|british telecom|virgin media|sky digital|sky uk|plusnet|talktalk|hyperoptic|community fibre|ee limited|ee mobile|smarty|voxi|lebara|lyca ?mobile|id mobile|tesco mobile")],
  ['Fuel and transport', W("tesco pfs|tesco petrol|sainsbury'?s petrol|sainsbury'?s pfs|asda petrol|asda pfs|asda express petrol|morrisons petrol|morrisons fuel|morrisons pfs|shell(?! energy)|esso|texaco|bp|gulf|jet petrol|applegreen|moto hospitality|welcome break|euro garages|eg group|mfg|motor fuel group|trainline|national rail|tfl|transport for london|stagecoach|first bus|arriva|national express|megabus|avanti|lner|crosscountry|gwr|northern rail|west midlands railway|uber(?! ?eats)|bolt\\.eu|ringgo|paybyphone|ncp|justpark|dart charge|ev charging|pod point|instavolt|ionity|bp pulse")],
  ['Groceries', W("tesco|sainsbury'?s|sainsburys|asda|morrisons|aldi|lidl|waitrose|iceland|ocado|farmfoods|co-?op food|coop food|co-?op group food|central co-?op|m ?& ?s simply food|m&s food|marks ?& ?spencer food|spar|budgens|booths|costco|heron foods|jack'?s|one stop|londis|nisa|premier stores|mcColl'?s|getir|gorillas")],
  ['Eating out', W("mcdonald'?s|mcdonalds|kfc|burger king|greggs|costa coffee|costa|starbucks|caffe nero|pret a manger|pret|nando'?s|nandos|subway|domino'?s|dominos|pizza hut|papa john'?s|wetherspoon|j d wetherspoon|wagamama|five guys|tim hortons|frankie ?& ?benny'?s|toby carvery|harvester|beefeater|just ?eat|deliveroo|uber ?eats")],
  ['TV and subscriptions', W("netflix|spotify|disney ?plus|disney\\+|amazon prime|prime video|apple\\.com/bill|apple services|now tv|nowtv|youtube premium|audible|dazn|britbox|paramount\\+|tv licen[cs]e")],
  ['Water', W("severn trent|thames water|united utilities|yorkshire water|anglian water|welsh water|dwr cymru|southern water|south west water|wessex water|northumbrian water|affinity water|south staffs water|scottish water")],
  ['Car and bike', W("dvla|halfords|kwik ?fit|euro car parts|national tyres|ats euromaster|formula one autocentres|mot centre")],
  ['Home', W("b ?& ?q|b and q|wickes|screwfix|toolstation|ikea|dunelm|homebase|the range|wilko|home bargains|b&m|b ?& ?m bargains|robert dyas|argos")],
  ['Clothes', W("primark|tk ?maxx|sports direct|jd sports|next retail|next directory|next plc|new look|river island|h ?& ?m|zara|matalan|peacocks|mountain warehouse|go outdoors|regatta|millets")],
  ['Pets', W("pets at home|jollyes|zooplus|monster pet supplies|vets4pets|medivet")],
  ['Health', W("boots|superdrug|lloyds pharmacy|lloydspharmacy|well pharmacy|specsavers|vision express|bupa|nhs prescription|prescription prepayment")],
  ['Hobbies', W("steam games|steampowered|playstation|xbox|nintendo|games workshop|hobbycraft")]
];
/** The standard category name for a description, or ''. */
function shopCategory(desc) {
  const d = String(desc || '');
  for (const [name, re] of SHOPS) if (re.test(d)) return name;
  return '';
}
/** A category for a regular bill or income found in statements, by its name: rent, council tax, a gym… then the shops above. */
const BILLS = [
  ['Rent or mortgage', W('rent|landlord|lettings?|letting agent|estate agents?|mortgage|housing association|homes? ltd')],
  ['Council tax', W('council tax|council|borough|district council|city council')],
  ['Insurance', W('insurance|assurance|insure|admiral|aviva|direct line|lv=|hastings|churchill|axa|zurich|legal ?& ?general|vitality|petplan')],
  ['Hobbies', W('gym|fitness|puregym|pure gym|the gym group|david lloyd|nuffield health|anytime fitness|leisure centre|bannatyne|everyone active')],
  ['Car and bike', W('car finance|motor finance|black horse|close brothers|santander consumer|vehicle tax|rac|green flag|the aa')],
  ['Children', W('nursery|childcare|school meals|parentpay|child maintenance|cms')]
];
function guessCategory(name, kind) {
  if (kind === 'income') return 'Income'; // there's one income category as standard
  const d = String(name || '');
  for (const [n, re] of BILLS) if (re.test(d)) return n;
  return shopCategory(d);
}
module.exports = { shopCategory, guessCategory, SHOPS };
