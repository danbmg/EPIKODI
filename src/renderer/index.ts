import './styles.css';

// Point d'entrée de la page : vérifie que le pont IPC répond.
async function init(): Promise<void> {
  const version = await window.epikodi.getVersion();
  document.title = `EpiKodi ${version}`;
}

void init();
