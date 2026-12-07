import { useEffect, useState } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'account'; id: string }
  | { name: 'claim'; id: string; findingId: string }
  | { name: 'recap'; id: string }
  | { name: 'notfound'; path: string };

export function parseHash(hash: string): Route {
  const path = decodeURIComponent(hash.replace(/^#/, '')).replace(/\/+$/, '') || '/';
  if (path === '/' || path === '') return { name: 'home' };
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'account' && parts[1]) {
    if (parts.length === 2) return { name: 'account', id: parts[1] };
    if (parts[2] === 'claim' && parts[3] && parts.length === 4) return { name: 'claim', id: parts[1], findingId: parts[3] };
    if (parts[2] === 'recap' && parts.length === 3) return { name: 'recap', id: parts[1] };
  }
  return { name: 'notfound', path };
}

export function href(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'account':
      return `#/account/${route.id}`;
    case 'claim':
      return `#/account/${route.id}/claim/${encodeURIComponent(route.findingId)}`;
    case 'recap':
      return `#/account/${route.id}/recap`;
    case 'notfound':
      return '#/';
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseHash(window.location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
