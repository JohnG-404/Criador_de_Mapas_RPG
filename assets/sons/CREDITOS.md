# Sons ambientes

Os 10 sons foram criados do zero para o Atlas Board por [tools/sons.py](../../tools/sons.py), só
com síntese (ruído filtrado, osciladores e eco). Não há gravações nem arquivos de terceiros. As
"vozes" da taverna são sílabas sintéticas, sem palavras.

Para refazer: `python3 tools/sons.py` (precisa de numpy e ffmpeg).

## Trocar por uma gravação

Um arquivo com o mesmo nome substitui o som. Ele precisa repetir a cada 40 s e ter mais 0,5 s de
continuação em cada ponta (41 s no total). Use só áudio com licença que permita redistribuir, como
CC0, e anote a origem aqui.
