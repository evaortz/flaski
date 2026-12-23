# Licencias de terceros

Flaski (licencia MIT) incluye o usa estos componentes:

| Componente | Uso | Licencia |
|---|---|---|
| [Hanzi Writer](https://hanziwriter.org) de David Chanin (`js/vendor/hanzi-writer.min.js`, v3.7.3) | Animación del orden de trazos y corrección trazo a trazo | MIT — `hanzi-writer-MIT.txt` |
| [Datos japoneses para Hanzi Writer](https://github.com/chanind/hanzi-writer-data-jp) (`@jamsch/hanzi-writer-data-jp` 0.0.3, se descargan desde jsDelivr al usarlos) | Trazos de unos 2.900 kanji | Arphic Public License y LGPL — carpeta `hanzi-writer-data-jp/`. Proceden de [animCJK](https://github.com/parsimonhi/animCJK) y [Make Me A Hanzi](https://github.com/skishore/makemeahanzi), a partir de fuentes de Arphic Technology |
| [Datos chinos para Hanzi Writer](https://github.com/chanind/hanzi-writer-data) (`hanzi-writer-data` 2.0, se descargan desde jsDelivr) | Trazos de caracteres chinos | Arphic Public License |
| [supabase-js](https://github.com/supabase/supabase-js) 2.117.2 y sus paquetes `@supabase/*` (`js/vendor/supabase.js`, empaquetado con esbuild) | Conexión con Supabase (cuentas y nube) | MIT — `supabase-js-MIT.txt` |
| [fzstd](https://github.com/101arrowz/fzstd) 0.1.1 de Arjun Barrett (`js/vendor/fzstd.js`) | Descomprimir los mazos de Anki modernos (Zstandard) | MIT — `fzstd-MIT.txt` |
| [rosaenlg-gender-es](https://github.com/RosaeNLG/rosaenlg) 4.4.0 de Ludan Stoecklé y Samuel Westrich (`js/vendor/gender-es.js`, pasado a módulo ES; se carga solo al abrir las sugerencias) | Género de los sustantivos en las preguntas sugeridas («¿Cuántas fases…?») | MIT — `rosaenlg-gender-es-MIT.txt` |
| [PDF.js](https://mozilla.github.io/pdf.js/) 4.10.38 de Mozilla (`js/vendor/pdfjs/`; las tablas de caracteres y fuentes estándar se descargan de jsDelivr solo si un PDF las necesita) | Leer los PDF que se importan como apuntes | Apache 2.0 — `pdfjs-Apache-2.0.txt` |
| [Lucide](https://lucide.dev) (`js/icons.js`, solo los iconos usados) | Iconos de la interfaz | ISC — `lucide-ISC.txt` |
| [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) de Microsoft (`js/icons.js`, solo «fire», estilo Flat) | Icono de la racha en Inicio | MIT — `fluentui-emoji-MIT.txt` |
| [emojibase-data](https://emojibase.dev) 17.0.0 (`data/emoji.json`, recortado) | Nombres en español de los emojis | MIT |
| [Inter](https://rsms.me/inter/) de Rasmus Andersson (`fonts/inter-*`, `css/fonts.css`) | Tipografía de toda la app | SIL Open Font License 1.1 — `inter-OFL.txt` |
| [Atkinson Hyperlegible](https://www.brailleinstitute.org/freefont/) del Braille Institute (`fonts/`, `css/fonts.css`) | Opción de letra para las tarjetas («Legible») | SIL Open Font License 1.1 — `atkinson-hyperlegible-OFL.txt` |
| [General Sans](https://www.fontshare.com/fonts/general-sans) de Indian Type Foundry (`fonts/general-sans-*`, `css/fonts.css`) | Ya no se usa en la interfaz (sustituida por Inter) | ITF Free Font License (uso personal y comercial gratuito) — https://www.fontshare.com/licenses/itf-ffl |
| Mi Letra y Mi Letra Script, la letra de Eva (`fonts/mi-letra.woff2`, `fonts/mi-letra-script.woff2`, `tests/fuente-letra.py`) | Propias |
| [Gochi Hand](https://fonts.google.com/specimen/Gochi+Hand) de Juan Pablo del Peral (`fonts/gochi-hand-400-latin.woff2`, `css/fonts.css`) | Letra «a mano» de las cifras grandes y los títulos | SIL Open Font License 1.1 — `gochi-hand-OFL.txt` |
