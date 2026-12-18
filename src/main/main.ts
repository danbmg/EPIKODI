import { app, BrowserWindow, Menu, net } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { openDatabase, type Db } from './database';
import { FFMPEG_PATH, FFPROBE_PATH } from './ffmpegPaths';
import { MetadataIndexer } from './indexer';
import { notifyLibraryChanged, notifyPluginsChanged, registerIpcHandlers } from './ipc';
import { MediaLibrary } from './library';
import { createMediaTools } from './metadata';
import { PlaylistStore } from './playlists';
import { PodcastService, type Fetcher } from './podcasts';
import { handleProtocol, registerSchemePrivileges } from './protocol';
import { SourceManager } from './sources';
import { StreamStore } from './streams';
import { SettingsStore } from './settings';
import { MovieInfoService } from './tmdb';
import { PluginManager } from './plugins';
import { DEFAULT_THEME, ThemeStore } from './themes';

// Sous Windows, l'installeur Squirrel relance l'app pendant l'install/désinstall : on quitte direct.
if (started) {
  app.quit();
}

// Permet aux tests de lancer l'app avec un profil (base de données, cache) jetable.
if (process.env.EPIKODI_USER_DATA) {
  app.setPath('userData', process.env.EPIKODI_USER_DATA);
}

registerSchemePrivileges();

let db: Db | undefined;
let windowBackground = '#0f1115';

// Crée la fenêtre principale et charge la page du renderer.
function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 640,
    minHeight: 420,
    title: 'EpiKodi',
    backgroundColor: windowBackground,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Affiche la fenêtre une fois la page peinte, pour éviter un flash blanc.
  mainWindow.once('ready-to-show', () => mainWindow.show());

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    // Le menu natif est retiré : on redonne F12 / Ctrl+Shift+I pour les DevTools en dev.
    mainWindow.webContents.on('before-input-event', (_event, input) => {
      const isF12 = input.key === 'F12';
      const isCtrlShiftI = input.control && input.shift && input.key.toLowerCase() === 'i';
      if (input.type === 'keyDown' && (isF12 || isCtrlShiftI)) {
        mainWindow.webContents.toggleDevTools();
      }
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }
}

app.on('ready', () => {
  Menu.setApplicationMenu(null);

  const userData = app.getPath('userData');
  db = openDatabase(path.join(userData, 'library.db'));
  const library = new MediaLibrary(db);
  const indexer = new MetadataIndexer(
    library,
    createMediaTools(FFMPEG_PATH, FFPROBE_PATH),
    path.join(userData, 'thumbnails'),
    notifyLibraryChanged,
  );
  // Après chaque scan : on prévient la page et on lit les métadonnées des nouveaux fichiers.
  const sources = new SourceManager(library, () => {
    notifyLibraryChanged();
    void indexer.schedule();
  });
  // Requêtes réseau via la pile de Chromium (même User-Agent et proxy que le lecteur) : certains serveurs
  // de radio refusent le client HTTP de Node.
  const fetcher: Fetcher = (url, init) => net.fetch(url, init);
  const settings = new SettingsStore(db);

  // Plugins livrés avec l'app, puis ceux de l'utilisateur (les tests imposent leur propre dossier).
  const builtInPlugins =
    process.env.EPIKODI_PLUGINS_DIR ?? (app.isPackaged ? path.join(process.resourcesPath, 'plugins') : path.join(app.getAppPath(), 'plugins'));
  const userPluginsDir = path.join(userData, 'plugins');
  const plugins = new PluginManager(
    [
      { dir: builtInPlugins, builtIn: true },
      { dir: userPluginsDir, builtIn: false },
    ],
    {
      fetcher,
      disabled: {
        get: () => settings.get('disabledPlugins'),
        set: (ids) => settings.update({ disabledPlugins: ids }),
      },
      onChange: notifyPluginsChanged,
    },
  );
  // Une erreur non rattrapée venant d'un plugin le désactive au lieu de faire tomber l'app.
  const onUncaught = (error: unknown): void => {
    if (!plugins.handleUncaught(error)) console.error('Uncaught error in the main process:', error);
  };
  process.on('uncaughtException', onUncaught);
  process.on('unhandledRejection', onUncaught);

  // Thèmes livrés avec l'app, puis ceux de l'utilisateur.
  const userThemesDir = path.join(userData, 'themes');
  const themes = new ThemeStore([
    { dir: app.isPackaged ? path.join(process.resourcesPath, 'themes') : path.join(app.getAppPath(), 'themes'), builtIn: true },
    { dir: userThemesDir, builtIn: false },
  ]);
  // Fond de la fenêtre aux couleurs du thème : pas de flash sombre avant l'application d'un thème clair.
  const background = (themes.get(settings.get('theme')) ?? themes.get(DEFAULT_THEME))?.variables['--bg'];
  if (background && /^#[0-9a-f]{3,8}$/i.test(background)) windowBackground = background;

  registerIpcHandlers({
    library,
    sources,
    playlists: new PlaylistStore(db),
    podcasts: new PodcastService(db, fetcher),
    streams: new StreamStore(db, fetcher),
    settings,
    // Les tests remplacent TheMovieDB par un faux serveur local.
    movies: new MovieInfoService(db, library, () => settings.get('tmdbApiKey'), {
      apiUrl: process.env.EPIKODI_TMDB_URL,
      imageUrl: process.env.EPIKODI_TMDB_IMAGE_URL,
      fetcher,
    }),
    plugins,
    pluginsReady: plugins.loadAll(),
    userPluginsDir,
    themes,
    userThemesDir,
  });
  handleProtocol(library);
  void indexer.schedule(); // reprend les fichiers restés en attente à la dernière fermeture

  createWindow();
});

// Quitte quand toutes les fenêtres sont fermées, hors macOS.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// macOS : recrée une fenêtre si on clique sur l'icône du dock sans fenêtre ouverte.
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.on('will-quit', () => {
  db?.close();
});
