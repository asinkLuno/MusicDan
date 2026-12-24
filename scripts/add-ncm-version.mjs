import { readFile, writeFile, rename } from 'node:fs/promises';
import { recordComments, recordLyrics } from './ncm-recording.mjs';

const [name, rawId] = process.argv.slice(2);
if (!['creep', 'november-rain'].includes(name) || !/^[1-9][0-9]+$/.test(rawId || ''))
  throw new Error('用法：bun run fixtures:add-version <场景> <歌曲ID>');
const path = new URL(`../tests/fixtures/ncm-${name}.json`, import.meta.url);
const fixture = JSON.parse(await readFile(path, 'utf8'));
const id = Number(rawId);
const song = fixture.searchResults.find((song) => song.songId === id);
if (!song || id === fixture.song.songId) throw new Error('请选择 fixture 搜索结果中的另一版本');
const { comments, total } = await recordComments(id);
const lyrics = await recordLyrics(id, fixture.source.previewPosition);
if (!comments.length || !Number.isFinite(total)) throw new Error('版本评论数据无效，保留旧 fixture');
fixture.tracks = { ...fixture.tracks, [id]: { song, comments, lyrics, capturedAt: new Date().toISOString() } };
fixture.commentCounts[id] = total;
fixture.previewSongIds = [...new Set([fixture.song.songId, ...(fixture.previewSongIds || []), id])];
const temporary = new URL(`../tests/fixtures/ncm-${name}.${process.pid}.tmp`, import.meta.url);
await writeFile(temporary, JSON.stringify(fixture, null, 2) + '\n');
await rename(temporary, path);
console.log(
  `Recorded version ${id}: ${comments.length} sampled comments, ${total} reported comments. Original recording retained.`,
);
