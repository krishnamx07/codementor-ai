import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';

const files = {
  'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Study Cards</title>
  <link rel="stylesheet" href="style.css">
  <script defer src="cards.js"></script>
</head>
<body>
  <main>
    <h1>Study Cards</h1>
    <p id="card" aria-live="polite"></p>
    <button id="flip">Show answer</button>
    <button id="next">Next card</button>
  </main>
</body>
</html>`,
  'style.css': `body {
  background: #eef4ef;
  font: 18px system-ui;
  text-align: center;
}
main { margin: 12vh auto; max-width: 24rem; }
#card {
  padding: 3rem 1rem;
  background: white;
  border-radius: 16px;
}
button {
  padding: 12px;
  border: none;
  border-radius: 8px;
  background: #193d32;
  color: white;
  cursor: pointer;
}`,
  'cards.js': `const cards = [
  ['What is HTML?', 'The language that gives a web page its structure.'],
  ['What is CSS?', 'The language that controls how a page looks.'],
  ['What is JavaScript?', 'A programming language that makes pages interactive.']
];
let index = 0;
let flipped = false;
const flip = document.querySelector('#flip');

function render() {
  document.querySelector('#card').textContent = cards[index][flipped ? 1 : 0];
  flip.textContent = flipped ? 'Show question' : 'Show answer';
}

flip.addEventListener('click', () => {
  flipped = !flipped;
  render();
});
document.querySelector('#next').addEventListener('click', () => {
  index = (index + 1) % cards.length;
  flipped = false;
  render();
});
render();`
};

export async function studyCards() {
  const archive = new ZipWriter(new BlobWriter('application/zip'));
  for (const [name, text] of Object.entries(files)) {
    await archive.add(name, new TextReader(text), { level: 0 });
  }
  return new File([await archive.close()], 'Study Cards.zip', { type: 'application/zip' });
}
