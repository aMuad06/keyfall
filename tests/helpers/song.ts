import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseMusicXml } from '@/songs/musicxml'
import { applyCorrections } from '@/songs/corrections'
import type { Song } from '@/songs/types'

/** Mia & Sebastian's Theme exactly as the app builds it (parsed MusicXML + corrections). */
export function realSong(): Song {
  const dir = resolve(__dirname, '../../assets/songs/mia-sebastian')
  const corr = JSON.parse(readFileSync(`${dir}/corrections.json`, 'utf8'))
  const parsed = parseMusicXml(readFileSync(`${dir}/parsed.musicxml`, 'utf8'), {
    id: 'mia-sebastian',
    sourceFile: 'source.pdf',
    sourceKind: 'pdf',
    ignoreOctaveShifts: corr.parse?.ignoreOctaveShifts,
  })
  return applyCorrections(parsed, corr).song
}
