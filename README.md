# Atlas Board

**Editor de mapas para RPG de mesa, no navegador: desenhe em 2D, veja o mesmo mapa em 3D e mostre aos jogadores só o que os personagens enxergam.**

### [Abrir o Atlas Board](https://johng-404.github.io/Criador_de_Mapas_RPG/)

Sem instalar e sem criar conta. Na primeira abertura, escolha entre um mapa em branco, um mapa gerado ou o exemplo pronto (depois, em **Arquivo → Primeiros passos**).

![Um personagem entra na estalagem, a névoa se abre com a visão dele e o mesmo mapa aparece em 3D](docs/imagens/demo.gif)

| Editor 2D | Vista 3D |
|---|---|
| ![Editor com o mapa da estalagem, a ficha de um personagem e a ordem de iniciativa](docs/imagens/editor-2d.webp) | ![O mesmo mapa em 3D, com paredes, objetos e miniaturas](docs/imagens/vista-3d.webp) |
| **Névoa de guerra (tela do mestre)** | **Janela dos jogadores** |
| ![Tela do mestre com a parte ainda não vista escurecida](docs/imagens/nevoa.webp) | ![Tela dos jogadores, só com a área que os personagens enxergam](docs/imagens/jogadores.webp) |

## O que dá para fazer

- **Desenhar** em grid quadrado ou hexagonal: terrenos, estradas e rios à mão livre, relevo, paredes, portas, objetos, nomes de lugares e imagens suas. Um pincel espalha árvores e pedras, e uma área inteira gira ou espelha de uma vez. Também dá para gerar masmorras, cavernas, regiões, vilas, tavernas e casas mobiliadas, ou gerar uma masmorra ou caverna só dentro de uma área selecionada.
- **Importar mapas prontos** do Dungeondraft e de outros programas (`.dd2vtt`, `.uvtt`), já com paredes, portas e luzes.
- **Organizar em camadas** de objetos e de terreno, com nome, ordem e opacidade, como a mobília do 2º andar.
- **Ver em 3D** o mesmo mapa, sem refazer nada.
- **Controlar a névoa**: ela se abre conforme a visão dos personagens, e paredes e portas fechadas bloqueiam.
- **Iluminar masmorras**: num mapa escuro, tochas e fogueiras iluminam, as paredes seguram a luz e os jogadores só veem o que está claro.
- **Jogar** com tokens e fichas prontas (D&D 5e e horror investigativo), dados 3D e ordem de iniciativa.
- **Mostrar aos jogadores** numa segunda janela ou por uma sala online, sem as notas do mestre e os inimigos escondidos. Na sala, só entra quem o mestre aceita, com convite por QR code, e cada jogador move o próprio personagem.
- **Revelar cartas e pistas**: uma imagem ou um texto em tela cheia na janela dos jogadores e na sala online, até o mestre recolher.
- **Ligar vários mapas** numa campanha, com escadas e portais.
- **Usar sem internet**: depois da primeira visita, a versão web abre mesmo sem conexão. Em **Arquivo → Usar sem internet** dá para guardar também o 3D e os sons e instalar o app pelo navegador.
- **Salvar e exportar**: arquivo `.rpgmap`, nuvem opcional, imagem (PNG, WebP ou JPEG), PDF em escala real e `.dd2vtt` para mesas virtuais. Dá para exportar só uma área e uma versão para os jogadores, com a névoa e sem as notas.

A lista completa de comandos e atalhos está em [docs/controles.md](docs/controles.md).

## Baixar o app

Há instaladores para Windows, Linux e macOS na [versão mais recente](https://github.com/JohnG-404/Criador_de_Mapas_RPG/releases/latest). No Windows, baixe o arquivo que termina em `x64-setup.exe`. O site é atualizado com mais frequência, então pode ter novidades que o app instalado ainda não tem. Mais detalhes em [App de desktop](#app-de-desktop-windows-linux-e-macos).

## Rodando localmente

Requer Node.js 22+.

```bash
npm install
npm run dev        # abre o editor em http://localhost:5173
npm test           # testes de lógica (Vitest)
npm run test:e2e   # testes no navegador (Playwright)
npm run test:carga   # desempenho num mapa 1000×1000 (no CI, compara com a main)
npm run build      # gera a versão final em dist/
```

## Estrutura

```
src/core/     modelo e lógica pura (grid quadrado e hex, câmera, documento em chunks,
              histórico de desfazer, pincel e balde), sem dependência de renderização
src/editor/   controlador do editor: estado, ferramentas e gestos
src/render/   desenho do mapa com PixiJS
src/ui/       interface em React
src/desktop.ts  integração com o app de desktop (só é usada dentro do app)
src-tauri/    app de desktop (Tauri 2): janela, ícones e instaladores
e2e/          testes no navegador
assets/       texturas e objetos (estilo escolhido: realista diurno)
docs/         controles, planejamento, imagens do README e propostas de estilo
.claude/skills/  guias de PixiJS, three.js e Supabase para agentes de código
tools/        scripts auxiliares (ex.: refazer as imagens do README)
```

O planejamento completo está em [docs/planejamento.md](docs/planejamento.md).

## Prévia online (GitHub Pages)

A cada push na `main`, o workflow `Deploy da prévia` publica o editor em https://johng-404.github.io/Criador_de_Mapas_RPG/.

## Versão web sem internet

O build gera `dist/sw.js` a partir de `src/offline/sw.js`, com a lista de arquivos da versão (`tools/offline.ts`). A página vem da internet quando há conexão e da cópia guardada quando não há. Só funciona no resultado de `npm run build` (com `npm run preview` ou publicado); em `npm run dev` fica desligado.

## App de desktop (Windows, Linux e macOS)

O mesmo editor também roda como app instalado, feito com [Tauri 2](https://tauri.app). No Windows ele usa o WebView2 que já vem no sistema, então o instalador é pequeno (poucos MB) e o 3D usa a placa de vídeo normalmente.

O que muda no app:

- **Salvar e Exportar** abrem a janela "Salvar como" do sistema.
- **Janela dos jogadores** abre como uma janela própria do app, que dá para arrastar para outro monitor ou TV. `F11` liga e desliga a tela cheia.
- **Arquivos `.rpgmap`** ficam associados ao app: dois cliques num mapa abrem o Atlas Board com ele.
- **Links de sala online e de nuvem** apontam para a versão web, para os jogadores abrirem no navegador.
- **Atualizações:** o app procura uma versão nova ao abrir e a cada 4 horas. Quando há, ele avisa, e **Atualizar agora** baixa, instala e abre o app de novo com o mesmo mapa. Também dá para procurar em **Arquivo → Procurar atualizações**. Quem tem a versão 0.6.0 ou anterior precisa baixar uma vez à mão a primeira versão com esse recurso.
- O salvamento automático e as versões anteriores continuam funcionando, guardados na pasta de dados do próprio app.

### Instaladores

As versões publicadas ficam em [Releases](https://github.com/JohnG-404/Criador_de_Mapas_RPG/releases).

Para testar algo que ainda não foi publicado, o workflow `App de desktop` gera os instaladores a cada push na `main` (e em PRs que mexem no app). Em **Actions → App de desktop → a execução mais recente → Artifacts**:

- `atlas-board-windows`: `Atlas Board_x.y.z_x64-setup.exe` (recomendado) e o `.msi`
- `atlas-board-linux`: `.AppImage`, `.deb` e `.rpm`
- `atlas-board-macos`: `.dmg` universal (Intel e Apple Silicon)

Os instaladores não têm assinatura digital, então o Windows SmartScreen pode avisar na primeira vez ("Mais informações → Executar assim mesmo"). No macOS, abra com o botão direito → Abrir.

Enviar uma tag `v*` (por exemplo `v0.5.0`) publica uma release nova com os instaladores dos três sistemas. O mesmo vale para **Actions → App de desktop → Run workflow** com "Publicar uma release" marcado, que cria a tag sozinho. A versão vem do `package.json` (e do `src-tauri/Cargo.toml`). As notas da página vêm de `docs/versoes/X.Y.Z.md`, que precisa existir antes de publicar.

### Chave das atualizações

O app só instala atualizações assinadas com a chave privada do projeto. Ela fica fora do repositório, no segredo `TAURI_SIGNING_PRIVATE_KEY` (**Settings → Secrets and variables → Actions**), e sem ela o workflow não publica releases. Guarde uma cópia: se a chave for perdida, os apps já instalados não conseguem mais se atualizar sozinhos.

O endereço consultado é o `latest.json` da release mais recente, que o workflow gera e confere a cada publicação.

### Rodar o app localmente

Requer Node.js 22+ e [Rust](https://rustup.rs) (no Linux, também as bibliotecas do WebKitGTK; veja os [pré-requisitos do Tauri](https://tauri.app/start/prerequisites/)).

```bash
npm run desktop:dev     # abre o app em modo de desenvolvimento
npm run desktop:build   # gera os instaladores em src-tauri/target/release/bundle/
```

## Créditos

A arte vem do SpriteCook, do [Poly Haven](https://polyhaven.com) e do [OpenGameArt](https://opengameart.org) (CC0). A origem de cada arquivo está em:

- [Terrenos](assets/terreno/realista/CREDITOS.md)
- [Paredes](assets/paredes/realista/CREDITOS.md)
- [Objetos](assets/objetos/realista/CREDITOS.md)
- [Modelos 3D](assets/modelos/CREDITOS.md)
- [Miniaturas 3D](assets/miniaturas/CREDITOS.md)
- [Sons ambientes](assets/sons/CREDITOS.md), criados por [tools/sons.py](tools/sons.py)
- [Tokens e fichas](assets/tokens/CREDITOS.md), com valores do SRD 5.1 (CC BY 4.0)
- [Arte original do SpriteCook](assets/spritecook/CREDITOS.md)

As [skills para agentes de código](.claude/skills/CREDITOS.md) vêm do PixiJS, do CloudAI-X e do Supabase (MIT).

As fontes Alegreya, Cinzel e Atkinson Hyperlegible usam a SIL Open Font License 1.1.

## Licença

O código usa a [licença MIT](LICENSE). A arte, as fichas e as fontes seguem as licenças indicadas nos créditos acima.
