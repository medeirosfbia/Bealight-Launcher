const paths = {
  library: 'M4 4h3.5v13H4zM9.5 7H13v10H9.500zM15.2 6.400l3.3-.9 3 11.2-3.3.9zM3 20.500h18.5',
  store: 'M4 10v9.500h16V10M3 9.5 4.8 4h14.400L21 9.500a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 19.500V14h4v5.5',
  dice: 'M6.500 4h11A2.500 2.500 0 0 1 20 6.500v11a2.500 2.500 0 0 1-2.500 2.500h-11A2.500 2.500 0 0 1 4 17.500v-11A2.500 2.500 0 0 1 6.500 4zM8.500 8.500h.01M12 12h.01M15.500 15.500h.01M15.500 8.500h.01M8.500 15.500h.01',
  note: 'M4.5 19.5l1-4.500L16 4.500l3.500 3.500L9 18.500zM13.500 7l3.500 3.500',
  collections: 'M4 9h16v10.500H4zM6 6h12M8 3.500h8',
  storage: 'M5 5h14l1.500 9v5h-17v-5zM3.500 14h17M16.500 16.500h.01',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20.500c.6-4 3.8-6 8-6s7.4 2 8 6',
  settings: 'M4 7h8M17 7h3M14.5 4.500v5M4 17h3M12 17h8M9.5 14.500v5',
  play: 'M8 5.5v13l10.5-6.5z',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20.5 20.5',
  star: 'M12 3.500l2.6 5.5 5.9.8-4.3 4.2 1.1 6L12 17.1 6.7 20l1.1-6L3.5 9.800l5.9-.8z',
  close: 'M6 6l12 12M18 6 6 18',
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

// A marca, um B em fita, é igual nos dois temas.
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="logo-top" gradientUnits="userSpaceOnUse" x1="14" y1="10" x2="44" y2="32">
          <stop stopColor="#12c4fb" />
          <stop offset="1" stopColor="#4a7bf5" />
        </linearGradient>
        <linearGradient id="logo-bottom" gradientUnits="userSpaceOnUse" x1="44" y1="32" x2="14" y2="54">
          <stop stopColor="#4a48c8" />
          <stop offset="1" stopColor="#9a4bf7" />
        </linearGradient>
      </defs>
      <g fill="none" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round">
        <path stroke="url(#logo-bottom)" d="M28 32h9a10.5 10.5 0 0 1 0 21H15V32" />
        <path stroke="url(#logo-top)" d="M15 32V11h19a10.5 10.5 0 0 1 0 21h-6" />
      </g>
    </svg>
  );
}
