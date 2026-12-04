import { Link, NavLink } from 'react-router';
import { Icon, Logo } from './Icon';

export const Brand = ({ to = '/' }) => (
  <Link to={to} className="brand" viewTransition aria-label="Interval, home">
    <Logo />
  </Link>
);

export const Tab = ({ to, icon, children, badge, end }) => (
  <NavLink to={to} end={end} viewTransition className="tab">
    <i className="tab-face">
      <Icon name={icon} />
      {badge > 0 && (
        <b className="badge" key={badge}>
          {badge}
        </b>
      )}
    </i>
    <span>{children}</span>
  </NavLink>
);
