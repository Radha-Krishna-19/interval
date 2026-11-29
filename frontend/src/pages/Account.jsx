import { useAuth } from '../lib/auth';
import { AccountSections } from '../ui/AccountSections';

const ROLE = { crew: 'Kitchen crew', manager: 'Manager', admin: 'Administrator' };

export default function Account() {
  const { user } = useAuth();
  return (
    <>
      <header className="head">
        <div>
          <h1>{user.name}</h1>
          <p className="muted">{ROLE[user.role]}</p>
        </div>
      </header>
      <div className="me">
        <AccountSections />
      </div>
    </>
  );
}
