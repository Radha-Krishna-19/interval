import { useEffect, useState } from 'react';
import { useAuth } from './auth';
import { disk } from './store';
import { useLoad } from './useLoad';

/** Admins work with any canteen, so they choose one; everyone else has exactly one. */
export function useStaffCanteen() {
  const { user } = useAuth();
  const admin = user.role === 'admin';
  const { data, reload } = useLoad(admin ? '/admin/canteens' : '/canteens');
  const [picked, setPicked] = useState(() => disk.read('iv_canteen', null));
  const list = data?.canteens ?? [];
  const id = admin ? (list.find((c) => c.id === picked) ?? list[0])?.id : user.canteen_id;
  useEffect(() => {
    if (admin && id) disk.write('iv_canteen', id);
  }, [admin, id]);
  return { id, canteen: list.find((c) => c.id === id), list, admin, setPicked, reload };
}

export function CanteenPicker({ staff }) {
  if (!staff.admin) return staff.canteen ? <span className="tag">{staff.canteen.name}</span> : null;
  return (
    <select
      className="picker"
      aria-label="Canteen"
      value={staff.id ?? ''}
      onChange={(e) => staff.setPicked(e.target.value)}
    >
      {staff.list.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
          {c.active ? '' : ' (closed)'}
        </option>
      ))}
    </select>
  );
}
