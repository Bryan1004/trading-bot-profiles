/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next-prod',
  experimental: {
    serverComponentsExternalPackages: ['@whiskeysockets/baileys', 'jimp', 'sharp'],
  },
};
export default nextConfig;
