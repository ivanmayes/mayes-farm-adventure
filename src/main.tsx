import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ModelGallery } from './dev/ModelGallery'
import { CharacterViewer } from './dev/CharacterViewer'
import { WildlifeViewer } from './dev/WildlifeViewer'

const q = new URLSearchParams(location.search)

// No <StrictMode>: in dev it mounts everything twice, and @react-three/rapier frees its physics
// world between the two mounts, which crashes the character on load (`npm run dev` only).
createRoot(document.getElementById('root')!).render(
  q.has('gallery') ? <ModelGallery /> : q.has('characters') ? <CharacterViewer /> : q.has('critters') ? <WildlifeViewer /> : <App />,
)

// Physics (Rapier) state can't be hot-swapped: any code change mid-play reloads the page instead.
if (import.meta.hot) import.meta.hot.on('vite:beforeUpdate', () => location.reload())
