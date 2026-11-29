import { useDeferredValue, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useLoad } from '../lib/useLoad';
import { Icon } from '../ui/Icon';
import {
  Button,
  Empty,
  Field,
  Loaded,
  Problem,
  Sheet,
  Switch,
  fieldError,
  toast,
  useAction,
} from '../ui/kit';

const ROLES = { customer: 'Customer', crew: 'Crew', manager: 'Manager', admin: 'Admin' };
const PAGE = 50;

export default function People() {
  const { user } = useAuth();
  const admin = user.role === 'admin';
  const [find, setFind] = useState('');
  const [page, setPage] = useState(0);
  const text = useDeferredValue(find.trim());
  const load = useLoad(
    `/users?search=${encodeURIComponent(text)}&skip=${page * PAGE}&limit=${PAGE}`,
  );
  const { data } = useLoad(admin ? '/admin/canteens' : '/canteens');
  const [invite, setInvite] = useState(false);
  const [edit, setEdit] = useState(null);
  const place = (id) => data?.canteens.find((c) => c.id === id)?.name ?? '';
  return (
    <>
      <header className="head">
        <h1>People</h1>
        <Button icon="plus" onClick={() => setInvite(true)}>
          Invite {admin ? 'staff' : 'crew'}
        </Button>
      </header>
      <label className="search">
        <Icon name="search" size={20} />
        <span className="sr">Search people</span>
        <input
          type="search"
          maxLength={60}
          placeholder="Name, email or roll number"
          value={find}
          onChange={(e) => {
            setFind(e.target.value);
            setPage(0);
          }}
        />
      </label>
      <Loaded load={load}>
        {({ users, total }) =>
          users.length ? (
            <>
              <ul className="edit-list gap">
                {users.map((u) => (
                  <li key={u.id} className="clay">
                    <button
                      type="button"
                      className="edit-row"
                      onClick={() => setEdit(u)}
                      disabled={u.id === user.id}
                    >
                      <span className="grow">
                        <b>{u.name}</b>
                        <small className="muted">{u.email}</small>
                      </span>
                      {!u.active && <span className="tag tag-bad">Off</span>}
                      {u.no_shows > 2 && (
                        <span className="tag tag-warn">{u.no_shows} not collected</span>
                      )}
                      <span className="tag">
                        {ROLES[u.role]}
                        {u.canteen_id && `, ${place(u.canteen_id)}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {total > PAGE && (
                <p className="row spread">
                  <Button kind="soft" disabled={!page} onClick={() => setPage(page - 1)}>
                    Back
                  </Button>
                  <span className="muted num">
                    {page * PAGE + 1} to {Math.min(total, (page + 1) * PAGE)} of {total}
                  </span>
                  <Button
                    kind="soft"
                    disabled={(page + 1) * PAGE >= total}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </Button>
                </p>
              )}
            </>
          ) : (
            <Empty title="Nobody matches that" />
          )
        }
      </Loaded>
      <Sheet open={invite} onClose={() => setInvite(false)} title="Invite someone">
        {invite && (
          <Invite
            admin={admin}
            me={user}
            canteens={data?.canteens ?? []}
            done={() => setInvite(false)}
          />
        )}
      </Sheet>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.name ?? ''}>
        {edit && (
          <Edit
            person={edit}
            admin={admin}
            canteens={data?.canteens ?? []}
            done={() => {
              setEdit(null);
              load.reload();
            }}
          />
        )}
      </Sheet>
    </>
  );
}

function Invite({ admin, me, canteens, done }) {
  const [role, setRole] = useState('crew');
  const { run, busy, error } = useAction(async (f) => {
    const canteen_id = role === 'admin' ? null : admin ? f.canteen_id : me.canteen_id;
    await api('/users/invite', { method: 'POST', body: { email: f.email, role, canteen_id } });
    toast(`Invitation sent to ${f.email}`);
    done();
  });
  const wrong = fieldError(error, 'email');
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      <Field
        label="Email"
        name="email"
        type="email"
        required
        autoFocus
        error={wrong}
        hint="They get a link that works for 3 days."
      />
      {admin && (
        <Field as="select" label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="crew">Crew: cook and hand over</option>
          <option value="manager">Manager: also menu, prices, sales</option>
          <option value="admin">Admin: everything</option>
        </Field>
      )}
      {admin && role !== 'admin' && (
        <Field as="select" label="Canteen" name="canteen_id" required>
          {canteens.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Field>
      )}
      <Problem error={wrong ? null : error} />
      <Button type="submit" busy={busy}>
        Send invitation
      </Button>
    </form>
  );
}

function Edit({ person, admin, canteens, done }) {
  const [role, setRole] = useState(person.role);
  const [canteen, setCanteen] = useState(person.canteen_id ?? '');
  const [active, setActive] = useState(person.active);
  const { run, busy, error } = useAction(async () => {
    const body = { active };
    if (admin) {
      body.role = role;
      if (role === 'crew' || role === 'manager') body.canteen_id = canteen;
    }
    await api(`/users/${person.id}`, { method: 'PATCH', body });
    toast('Saved. If their access changed, they were signed out.');
    done();
  });
  return (
    <div className="stack">
      <p className="muted">
        {person.email}
        {person.roll_number && `, ${person.roll_number}`}
      </p>
      <Switch label="Account is on" checked={active} onChange={setActive} />
      {admin && (
        <Field as="select" label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
          {Object.entries(ROLES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Field>
      )}
      {admin && (role === 'crew' || role === 'manager') && (
        <Field
          as="select"
          label="Canteen"
          value={canteen}
          onChange={(e) => setCanteen(e.target.value)}
        >
          <option value="" disabled>
            Choose
          </option>
          {canteens.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Field>
      )}
      <Problem error={error} />
      <Button busy={busy} onClick={run}>
        Save
      </Button>
    </div>
  );
}
