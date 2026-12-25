import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installFullscreenKey } from './desktop';
import { browserAutosave } from './editor/autosave';
import { isPlayerWindow } from './editor/playerSync';
import { startOffline } from './offline/offline';
import { App } from './ui/App';
import { PlayerApp } from './ui/PlayerApp';
import './ui/styles.css';
import '@fontsource/cinzel/latin-600.css';
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/atkinson-hyperlegible/latin-400.css';
import '@fontsource/atkinson-hyperlegible/latin-700.css';
import './ui/theme.css';
import './ui/shell.css';
import { applyA11y, syncA11yAcrossWindows } from './ui/a11y/settings';
import { installResponsiveLayout } from './ui/layout';

applyA11y();
syncA11yAcrossWindows();
installResponsiveLayout();

installFullscreenKey();

const root = createRoot(document.getElementById('root')!);
if (isPlayerWindow()) {
  root.render(<StrictMode><PlayerApp /></StrictMode>);
} else {
  startOffline();
  const autosave = browserAutosave();
  void autosave.load().then((saved) => {
    root.render(<StrictMode><App autosave={autosave} saved={saved} /></StrictMode>);
  });
}
