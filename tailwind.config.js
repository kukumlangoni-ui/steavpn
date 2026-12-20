/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/**/*.{js,ts,jsx,tsx,mdx}',
    './lib/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  safelist: [
    // Accent utility classes used via template-literal interpolation
    'bg-stea-primary/10',
    'bg-stea-primary/15',
    'text-stea-primary',
    'border-stea-primary/20',
    'border-stea-primary/30',
    'border-stea-primary/40',
    'bg-stea-secure/10',
    'bg-stea-secure/15',
    'text-stea-secure',
    'border-stea-secure/20',
    'bg-stea-connected/10',
    'bg-stea-connected/15',
    'text-stea-connected',
    'border-stea-connected/20',
    'border-stea-connected/25',
    'hover:border-stea-primary/40',
    // Phase 01 semantic aliases (used via interpolation)
    'bg-stea-success/10',
    'bg-stea-success/15',
    'text-stea-success',
    'border-stea-success/20',
    'bg-stea-info/10',
    'bg-stea-info/15',
    'text-stea-info',
    'border-stea-info/20',
    'bg-stea-warning/10',
    'bg-stea-warning/15',
    'text-stea-warning',
    'border-stea-warning/20',
    'bg-stea-danger/10',
    'text-stea-danger',
    'border-stea-danger/20',
  ],
  theme: {
    extend: {
      screens: {
        xs: '480px',
      },
      colors: {
        // Brand accent family (kept for backwards compat)
        'stea-primary': '#E88A1E',
        'stea-primary-hover': '#D07A16',
        'stea-primary-light': '#FDF0E0',
        // Semantic aliases (Phase 01) — prefer these in NEW code
        'stea-brand': '#E88A1E',
        'stea-brand-strong': '#D07A16',
        'stea-brand-soft': '#FDF0E0',
        'stea-ink': '#1A1A2E',
        // Text
        'stea-text-primary': '#1A1A2E',
        'stea-text-secondary': '#4A4A5A',
        'stea-text-light': '#8A8A9A',
        'stea-text-muted': '#8A8A9A',
        // Surfaces
        'stea-bg-primary': '#FAFAFA',
        'stea-bg-secondary': '#F5F6F8',
        'stea-bg-white': '#FFFFFF',
        'stea-surface': '#FAFAFA',
        'stea-surface-elevated': '#FFFFFF',
        'stea-surface-sunken': '#F5F6F8',
        // Borders
        'stea-border': '#E8E8EE',
        'stea-border-subtle': '#F0F0F5',
        // Status colors — semantic meaning, NOT brand
        'stea-connected': '#22C55E',
        'stea-success': '#22C55E',
        'stea-secure': '#3B82F6',
        'stea-info': '#3B82F6',
        'stea-warning': '#F59E0B',
        'stea-danger': '#EF4444',
        'stea-error': '#EF4444',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      letterSpacing: {
        tight: '-0.01em',
        tighter: '-0.02em',
      },
      boxShadow: {
        'stea-sm': '0 1px 3px rgba(0,0,0,0.05)',
        'stea-md': '0 4px 12px rgba(0,0,0,0.08)',
        'stea-lg': '0 8px 30px rgba(0,0,0,0.10)',
        'stea-xl': '0 20px 60px rgba(0,0,0,0.12)',
        'stea-glow': '0 0 40px rgba(232, 138, 30, 0.20)',
      },
      borderRadius: {
        'stea-sm': '8px',
        'stea': '12px',
        'stea-lg': '16px',
        'stea-xl': '20px',
      },
      transitionTimingFunction: {
        'stea': 'cubic-bezier(0.22, 1, 0.36, 1)',
        'stea-out': 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
      transitionDuration: {
        'stea-fast': '160ms',
        'stea-normal': '260ms',
        'stea-slow': '550ms',
      },
      maxWidth: {
        'stea-container': '1200px',
      },
      height: {
        'stea-header': '64px',
        'stea-header-mobile': '48px',
        'stea-button': '44px',
        'stea-button-lg': '56px',
      },
      keyframes: {
        fadeUp: {
          '0%': { opacity: '0', transform: 'translateY(16px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        pingSlow: {
          '75%, 100%': { transform: 'scale(1.7)', opacity: '0' },
        },
        slideInRight: {
          '0%': { transform: 'translateX(100%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        steaSpin: {
          'to': { transform: 'rotate(360deg)' },
        },
      },
      animation: {
        'fade-up': 'fadeUp 0.6s cubic-bezier(0.22, 1, 0.36, 1) both',
        'fade-in': 'fadeIn 0.5s ease-out both',
        'ping-slow': 'pingSlow 2.2s cubic-bezier(0, 0, 0.2, 1) infinite',
        'slide-in-right': 'slideInRight 0.3s ease-out forwards',
        'stea-spin': 'steaSpin 0.7s linear infinite',
      },
    },
  },
  plugins: [],
};
