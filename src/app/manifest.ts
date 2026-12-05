import type { MetadataRoute } from 'next'
import icon192 from './_pwa/icon-192.png'
import icon512 from './_pwa/icon-512.png'
import iconMaskable from './_pwa/icon-maskable-512.png'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Tide',
    short_name: 'Tide',
    description: 'Household budgeting for two',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f9f8f5',
    theme_color: '#427660',
    icons: [
      { src: icon192.src, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: icon512.src, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: iconMaskable.src, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
