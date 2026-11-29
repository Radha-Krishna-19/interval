import { createContext, useContext, useEffect, useState } from 'react';
import { api } from './api';
import { setZone } from './time';

const START = { org_name: '', timezone: 'Asia/Kolkata', email_domains: [], ai: false };
const ConfigContext = createContext(START);
export const useConfig = () => useContext(ConfigContext);

export function ConfigProvider({ children }) {
  const [config, setConfig] = useState(START);
  useEffect(() => {
    api('/config')
      .then((c) => {
        setZone(c.timezone);
        setConfig(c);
      })
      .catch(() => {}); // the defaults are good enough to show the page
  }, []);
  return <ConfigContext value={config}>{children}</ConfigContext>;
}
