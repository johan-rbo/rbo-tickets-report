// Directory of people who raise IT tickets.
//
// Every requester name found in a ticket ("Mel", "Melani", "Patrick N",
// melani@rbo.team...) is mapped to the full `name` listed here.
// Matching ignores case and accents. A short name also matches when it is the
// start of exactly one person's first name ("Mel" → "Mélani").
//
// To add someone, or a nickname, add an entry / alias below.
// ClickUp workspace members are added automatically.

module.exports = [
  { name: 'Mélani Mandrile',       aliases: ['Mel', 'Melani', 'Meli'] },
  { name: 'Aldana Szister',        aliases: ['Aldi'] },
  { name: 'Patrick Naeve',         aliases: ['Patrick N'] },
  { name: 'Jose Guillermo Garcia', aliases: ['Jose Garcia', 'Jose G'] },
  { name: 'Johan Martinez' },
  { name: 'Stefanie Jenkins' },
  { name: 'Mora Ghisolfi' },
  { name: 'Marco Boratyn' },
  { name: 'Leighton Harris' },
  { name: 'Shannan Visser' },
  { name: 'Camila Szwarc' },
  { name: 'Louise Barry-Taylor' },
  { name: 'Laura English' },
  { name: 'Sol Bouquez' },
  { name: 'Kelly Masoek' },
  { name: 'Maria Cantaro' },
  { name: 'Katia Madruga' },
  { name: 'Emily Ashman',          aliases: ['Emily Ashmann'] },
  { name: 'Roy Henderson' },
  { name: 'Amy Dunk' },
  { name: 'Felipe Almeida' },
  { name: 'DiAnei DioDonet' },
  { name: 'Brandon Wells' },
  { name: 'Vic Mastandrea' },
  { name: 'Daniel Dias' },
  { name: 'Maggie Finnegan' },
  { name: 'Adriel Kornschuh' },
  { name: 'Aimee Olivier' },
  { name: 'Gavin Martin' },
  { name: 'Mackenzie Howey' },
  { name: 'Omar Naseef' },
  { name: 'Elio Centurión' }
];
