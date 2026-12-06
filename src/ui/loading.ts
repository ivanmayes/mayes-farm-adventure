import { create } from 'zustand'

/** Loading stages, in order. The loading screen shows the current one. */
export type LoadStage = 'terrain' | 'models' | 'world' | 'ready'

type LoadingState = {
  stage: LoadStage
  /** 0..1 progress of the asset downloads (models and textures). */
  assets: number
  setStage: (stage: LoadStage) => void
  setAssets: (p: number) => void
}

export const useLoading = create<LoadingState>((set) => ({
  stage: 'terrain',
  assets: 0,
  setStage: (stage) => set({ stage }),
  setAssets: (assets) => set({ assets }),
}))
