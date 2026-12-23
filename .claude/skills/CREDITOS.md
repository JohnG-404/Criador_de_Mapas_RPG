# Créditos das skills

Guias em texto que agentes de código (como o Claude Code) leem ao mexer neste projeto. Não entram no app. Vieram de três coleções com licença **MIT**; o texto de cada licença está em [licencas/](licencas/).

| Pastas | Origem | Commit | Licença |
|---|---|---|---|
| `pixijs` | [pixijs/pixijs-skills](https://github.com/pixijs/pixijs-skills) (oficial) | `85b33ab522fb49069cb989d4cba47b59fbad6ed3` | [MIT](licencas/pixijs.txt) |
| `threejs-*` | [cloudai-x/threejs-skills](https://github.com/cloudai-x/threejs-skills) (comunidade) | `9dd1234d3a3bbc23be6d0d46bce63c2962b940c6` | [MIT](licencas/threejs.txt) |
| `supabase`, `supabase-postgres-best-practices` | [supabase/agent-skills](https://github.com/supabase/agent-skills) (oficial) | `c9be0e931b7930f7d02126d04774d904c381e7d7` | [MIT](licencas/supabase.txt) |

## O que mudou em relação ao original

- **PixiJS:** o 3D aponta para as skills de three.js, que é o que o projeto usa, em vez do `@pixi/3d`. Ficaram de fora `pixijs-3d` e `pixijs-sound`.
- **three.js:** as skills foram escritas para a versão r188 e o projeto usa a r181. Cada uma aponta para [project-r181.md](threejs-fundamentals/references/project-r181.md), escrito aqui, com as diferenças. Ficaram de fora `react-three-fiber`, `webxr`, `audio`, `physics` e `exporters`, e os links para elas.
- **Supabase:** entrou uma seção com as regras deste projeto (banco de produção, prefixo `atlas_`, acesso só por funções). Ficaram de fora o guia que manda abrir issues no repositório do Supabase, os históricos de versões e os modelos para quem escreve a skill.

## Para atualizar

Leia os arquivos novos antes de copiar, refaça as mudanças acima e troque os commits na tabela.
