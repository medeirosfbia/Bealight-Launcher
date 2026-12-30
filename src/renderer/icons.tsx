const paths = {
  library: 'M4 4h3.5v13H4zM9.5 7H13v10H9.500zM15.2 6.400l3.3-.9 3 11.2-3.3.9zM3 20.500h18.5',
  store: 'M4 10v9.500h16V10M3 9.5 4.8 4h14.400L21 9.500a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 19.500V14h4v5.5',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20.500c.6-4 3.8-6 8-6s7.4 2 8 6',
  settings: 'M4 7h8M17 7h3M14.5 4.500v5M4 17h3M12 17h8M9.5 14.500v5',
  play: 'M8 5.5v13l10.5-6.5z',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20.5 20.5',
  star: 'M12 3.500l2.6 5.5 5.9.8-4.3 4.2 1.1 6L12 17.1 6.7 20l1.1-6L3.5 9.800l5.9-.8z',
  back: 'M14.5 5 7.5 12l7 7',
  forward: 'M9.5 5l7 7-7 7',
  reload: 'M19.5 12a7.5 7.5 0 1 1-2.3-5.400M19.5 3.500v4.200h-4.2',
  home: 'M4 11.5 12 4.500l8 7M6 10v9.500h12V10',
  external: 'M13.5 4.500h6v6M19.5 4.5 11 13M17 13.500v6H4.500V7h6',
  sync: 'M4.5 10a8 8 0 0 1 14-3.500M19.5 3.500v4h-4M19.5 14a8 8 0 0 1-14 3.500M4.5 20.500v-4h4',
} as const;

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

const gamepad =
  'M452 396q4-4 12-4h18l6 6h48l6-6h18q8 0 12 4l10 8c8 10 14 36 20 68c3 18-6 26-17 25c-12-1-18-8-26-19c-5-8-10-10-18-10h-58c-8 0-13 2-18 10c-8 11-14 18-26 19c-11 1-20-7-17-25c6-32 12-58 20-68z';

// Versão compacta da marca (o 1, o controle e a prateleira), igual nos dois temas.
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="logo-shelf" x1="0" x2="1">
          <stop stopColor="#12c4fb"/>
          <stop offset=".5" stopColor="#4a86f5"/>
          <stop offset="1" stopColor="#7a3cf0"/>
        </linearGradient>
        <linearGradient id="logo-one" x2="0" y2="1">
          <stop stopColor="#12bdfb"/>
          <stop offset="1" stopColor="#6a45ea"/>
        </linearGradient>
      </defs>
      <path fill="url(#logo-one)" d="M23 9.500C27.5 8.5 30 6 31.5 1.500H39V30H29.500V15.500C27.5 16.8 25.5 17.5 23 17.700z"/>
      <g transform="translate(-96 -73) scale(.25)">
        <path d={gamepad} fill="#0c1118" stroke="#0c1118" strokeWidth="16"/>
        <path d={gamepad} fill="url(#logo-shelf)"/>
        <path fill="#fff" d="M458 414h10v12h12v10h-12v12h-10v-12h-12v-10h12z"/>
        <path fill="#2be37f" stroke="#2be37f" strokeWidth="3" strokeLinejoin="round" d="M502 419v24l22-12z"/>
        <circle cx="559" cy="418" r="6.5" fill="#fff"/>
        <circle cx="559" cy="445" r="6.5" fill="#fff"/>
        <circle cx="546" cy="431.5" r="6.5" fill="#fff"/>
        <circle cx="572" cy="431.5" r="6.5" fill="#fff"/>
      </g>
      <path fill="url(#logo-shelf)" d="M1.5 42h4.500v11h52V42h4.500v15.500h-61z"/>
      <path fill="#5a63ee" d="M8 59h6l1 4h-4.500zM56 59h-6l-1 4h4.500z"/>
    </svg>
  );
}
