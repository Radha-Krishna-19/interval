import '../styles/staff.css';
import { useLocation } from 'react-router';
import { useAuth } from '../lib/auth';
import { useLive, useOnline } from '../lib/live';
import { Brand, Tab } from './Brand';

export default function StaffShell({ children }) {
  const { user } = useAuth();
  const online = useOnline();
  const { pathname } = useLocation();
  useLive(() => {}); // keeps the connection open on every staff screen
  return (
    <div className={`staff ${pathname === '/kitchen' ? 'kitchen-mode' : ''}`}>
      <nav className="rail" aria-label="Main">
        <Brand to="/kitchen" />
        <div className="rail-links">
          <Tab to="/kitchen" icon="ticket" end>
            Board
          </Tab>
          <Tab to="/kitchen/stock" icon="box">
            Stock
          </Tab>
          {user.role !== 'crew' && (
            <>
              <Tab to="/manage/sales" icon="chart">
                Sales
              </Tab>
              <Tab to="/manage/status" icon="pulse">
                Status
              </Tab>
              <Tab to="/manage/growth" icon="bulb">
                Growth
              </Tab>
              <Tab to="/manage/menu" icon="menu">
                Menu
              </Tab>
              <Tab to="/manage/canteen" icon="gear">
                Canteen
              </Tab>
              <Tab to="/manage/people" icon="people">
                People
              </Tab>
            </>
          )}
          <Tab to="/account" icon="user">
            You
          </Tab>
        </div>
        <p className={`online ${online ? 'yes' : ''}`}>
          <i /> {online ? 'Live' : 'Reconnecting'}
        </p>
      </nav>
      <main id="main">{children}</main>
    </div>
  );
}
