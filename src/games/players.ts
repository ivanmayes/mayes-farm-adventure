/**
 * Who's playing: the character you play as (its name from src/player/characters).
 * Every score board files a result under this name.
 */
import { characterById } from '../player/characters'
import { useWorld } from '../world/store'

export const playerName = () => characterById(useWorld.getState().character).name
