.PHONY: import examples dictionary dutch-dictionary danish-dictionary core-vocabulary check

import:
	python3 scripts/import_texts.py
	node scripts/build_examples.mjs

examples:
	node scripts/build_examples.mjs

dictionary:
	npm run latin-dictionary

dutch-dictionary:
	python3 scripts/build_dutch_dictionaries.py

danish-dictionary:
	python3 scripts/build_danish_dictionary.py

core-vocabulary:
	node scripts/build_core_vocabulary.mjs

check:
	python3 scripts/import_texts.py --check
	node scripts/build_examples.mjs --check
	PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -v
	node --test tests/*.mjs
	node --check pagination.js
	node --check app.js
	node --check data.js
	node --check dictionary.js
	node --check generated/imported-books.js
	node --check generated/imported-latin-dictionary.js
	node --check generated/imported-greek-dictionary.js
	node --check generated/imported-old-english-dictionary.js
	node --check generated/imported-middle-dutch-dictionary.js
	node --check generated/imported-dutch-dictionary.js
	node --check generated/imported-danish-dictionary.js
	node --check generated/core-vocabulary.js
	node --check generated/examples/manifest.js
	node --check own-text-latin.js
	node --check scansion.js
