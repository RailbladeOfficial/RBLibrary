/* =============================================================================
   BRITISH SPELLINGS THE US ENGLISH CHECK LOOKS FOR
   -----------------------------------------------------------------------------
   Whole words only, any case, so "labelled" is caught and ARIA's
   "aria-labelledby" (one word, the attribute's real name) is not. Each entry
   is a regular expression fragment. Kept to words that are wrong in US
   English, never ones both sides use (dialogue, towards).
   ========================================================================== */

const ISE = [
  "organis", "realis", "recognis", "customis", "initialis", "prioritis", "finalis", "minimis", "maximis",
  "normalis", "serialis", "deserialis", "apologis", "summaris", "categoris", "authoris", "optimis",
  "synchronis", "utilis", "emphasis", "visualis", "memoris", "sanitis", "standardis", "specialis",
  "characteris", "capitalis", "materialis", "localis", "personalis", "randomis", "tokenis", "criticis",
  "favouris", "harmonis", "itemis", "stabilis", "neutralis", "centralis",
];

export const BRITISH = [
  // -our
  "colours?", "colour(?:ed|ing|ful|less|way|ways)", "behaviours?", "behavioural", "favourites?",
  "favour(?:s|ed|ing|able)?", "honour(?:s|ed|ing|able)?", "flavours?", "neighbours?", "neighbourhoods?",
  "labour(?:s|ed|ing)?", "rumours?", "armour(?:s|ed)?", "harbours?", "endeavours?", "humour(?:s|ous)?",
  "vigour", "parlours?",
  // -re
  "centre(?:s|d)?", "metres?", "litres?", "theatres?", "fibres?", "calibres?", "spectres?", "sombre", "lustre",
  // doubled l
  "cancell(?:ed|ing|er)", "travell(?:ed|ing|er|ers)", "labell(?:ed|ing|er)", "modell(?:ed|ing|er)",
  "signall(?:ed|ing)", "fuell(?:ed|ing)", "levell(?:ed|ing)", "totall(?:ed|ing)", "tunnell(?:ed|ing)",
  "channell(?:ed|ing)", "marshall(?:ed|ing)", "counsell(?:ed|ing|or)", "marvellous", "jewellery",
  "fulfil(?:s|ment)?", "skilful(?:ly)?", "wilful(?:ly)?", "instalments?", "enrolments?",
  // -ise / -yse
  `(?:${[...new Set(ISE)].join("|")})(?:e|es|ed|ing|ation|ations|able|er|ers)`,
  "analys(?:e|es|ed|ing)", "paralys(?:e|es|ed|ing)", "catalys(?:e|es|ed|ing)",
  // -ce / -se
  "licence", "licences", "defence", "offence", "pretence", "practis(?:e|es|ed|ing)",
  // other
  "judgement", "acknowledgements?", "catalogue(?:s|d)?", "analogue", "greys?", "greyed", "greying",
  "programmes?", "aluminium", "cheques?", "tyres?", "kerbs?", "whilst", "amongst", "learnt", "spelt",
  "artefacts?", "manoeuvres?", "ageing", "storeys?", "sceptic(?:al|s)?", "ploughs?", "draughts?",
  "moulds?", "smoulder(?:s|ed|ing)?", "oestrogen", "paediatric", "encyclopaedia",
];
