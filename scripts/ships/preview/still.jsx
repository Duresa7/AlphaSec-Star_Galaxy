// The app's own live preview, held still. Driven by ../stills.mjs.
import { createRoot } from 'react-dom/client';
import { shipCatalog as ships } from '/src/data/shipCatalog.ts';
import { PreviewCanvas } from '/src/components/map/builders/ShipPreview.tsx';

const root = createRoot(globalThis.document.getElementById('root'));
globalThis.files = ships.map((ship) => ship.still);

/** A picture of the ship that this still belongs to. */
globalThis.still = (file) =>
  new Promise((done) => {
    const ship = ships.find((s) => s.still === file);
    const take = () => done(globalThis.document.querySelector('canvas').toDataURL('image/png'));
    root.render(<PreviewCanvas key={file} ship={ship} turning={false} onDrawn={take} />);
  });
