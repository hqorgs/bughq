import { describe, expect, test } from 'bun:test'
import { AVATAR_MAX_BYTES, avatarUrl, decodeAvatar, sniffAvatarMime } from '../../app/Support/avatars'

const PNG = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0]
const JPEG = [0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0]
const WEBP = [0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]
const b64 = (bytes: number[]) => Buffer.from(bytes).toString('base64')

describe('profile photo bytes', () => {
  test('the type comes from the magic bytes', () => {
    expect(sniffAvatarMime(new Uint8Array(PNG))).toBe('image/png')
    expect(sniffAvatarMime(new Uint8Array(JPEG))).toBe('image/jpeg')
    expect(sniffAvatarMime(new Uint8Array(WEBP))).toBe('image/webp')
    expect(sniffAvatarMime(new TextEncoder().encode('GIF89a......'))).toBeNull()
  })

  test('an SVG is refused, whatever the data URL claims', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64')
    expect(decodeAvatar(`data:image/png;base64,${svg}`)).toEqual({ ok: false, error: 'Use a PNG, JPEG or WebP image.' })
  })

  test('a canvas data URL and bare base64 both decode', () => {
    const viaUrl = decodeAvatar(`data:image/webp;base64,${b64(WEBP)}`)
    const bare = decodeAvatar(b64(PNG))
    expect(viaUrl.ok && viaUrl.mime).toBe('image/webp')
    expect(bare.ok && bare.mime).toBe('image/png')
  })

  test('missing, malformed and oversized input is refused before storage', () => {
    expect(decodeAvatar(undefined).ok).toBe(false)
    expect(decodeAvatar(42).ok).toBe(false)
    expect(decodeAvatar('not base64 at all!').ok).toBe(false)
    const big = new Uint8Array(AVATAR_MAX_BYTES + 1)
    big.set(PNG)
    expect(decodeAvatar(Buffer.from(big).toString('base64')).ok).toBe(false)
  })

  test('the URL changes when the photo does', () => {
    expect(avatarUrl(8, '2026-12-23T10:00:00Z')).toBe('/api/avatars/8?v=1798020000000')
    expect(avatarUrl(8, '2026-12-23T10:00:01Z')).not.toBe(avatarUrl(8, '2026-12-23T10:00:00Z'))
  })
})
