import { Component, Suspense, lazy, useEffect } from 'react';
import {
  Navigate,
  Outlet,
  RouterProvider,
  ScrollRestoration,
  createBrowserRouter,
  useLocation,
  useRouteError,
} from 'react-router';
import { AuthProvider, homeOf, useAuth } from './lib/auth';
import { ConfigProvider } from './lib/config';
import { Button, Empty, Skeleton, Toasts } from './ui/kit';
import { Login, Register, Join, Forgot, Reset } from './pages/Auth';

// Each screen is its own file, downloaded when it's needed. The student ones travel together.
const student = () => import('./pages/student');
const pick = (name) => lazy(() => student().then((m) => ({ default: m[name] })));
const StudentShell = pick('StudentShell');
const BareShell = pick('BareShell');
const Menu = pick('Menu');
const Plate = pick('Plate');
const Orders = pick('Orders');
const Order = pick('Order');
const Landing = lazy(() => import('./pages/Landing'));
const Counter = lazy(() => import('./pages/Counter'));
const Me = lazy(() => import('./pages/Me'));
const Plan = lazy(() => import('./pages/Plan'));
const StaffShell = lazy(() => import('./ui/StaffShell'));
const Kitchen = lazy(() => import('./pages/Kitchen'));
const Stock = lazy(() => import('./pages/Stock'));
const Account = lazy(() => import('./pages/Account'));
const ManageMenu = lazy(() => import('./pages/ManageMenu'));
const Canteen = lazy(() => import('./pages/Canteen'));
const People = lazy(() => import('./pages/People'));
const Sales = lazy(() => import('./pages/Sales'));
const Growth = lazy(() => import('./pages/Growth'));
const Wall = lazy(() => import('./pages/Wall'));

const bars = <Skeleton n={4} className="page" />;
const waiting = (
  <main id="main">
    <h1 className="sr">Loading</h1>
    {bars}
  </main>
);

/** Only for showing the right screen. The server checks every request by itself. */
function Guard({ roles, shell: Shell }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  if (user === undefined) return waiting;
  if (!user) return <Navigate to="/login" replace state={{ from: pathname }} />;
  if (!roles.includes(user.role)) return <Navigate to={homeOf(user)} replace />;
  return (
    <Shell>
      <Suspense fallback={bars}>
        <Outlet />
      </Suspense>
    </Shell>
  );
}

function Guest() {
  const { user } = useAuth();
  const { state } = useLocation();
  if (user === undefined) return waiting;
  if (user) return <Navigate to={state?.from ?? homeOf(user)} replace />;
  return <Outlet />;
}

function Home() {
  const { user } = useAuth();
  if (user === undefined) return waiting;
  return user ? <Navigate to={homeOf(user)} replace /> : <Landing />;
}

const TITLES = {
  login: 'Sign in',
  register: 'Join',
  menu: 'Menu',
  counter: 'The counter',
  plate: 'Your plate',
  orders: 'Orders',
  me: 'You',
  account: 'You',
  plan: 'Week plan',
  kitchen: 'Kitchen',
  manage: 'Manage',
  wall: 'Now serving',
};

function Root() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = `${TITLES[pathname.split('/')[1]] ?? 'Spend the break eating'} · Interval`;
  }, [pathname]);
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Suspense fallback={waiting}>
        <Outlet />
      </Suspense>
      <Toasts />
      <ScrollRestoration />
    </>
  );
}

function Lost() {
  return (
    <main className="page" id="main">
      <Empty top title="There is no such page">
        <p>The link may be old.</p>
        <Button to="/">Go home</Button>
      </Empty>
    </main>
  );
}

function Crash() {
  if (useRouteError()?.status === 404) return <Lost />;
  // After a new version is published, an old tab asks for files that are gone: reload gets them.
  return (
    <main className="page" id="main">
      <Empty top title="Something broke on this screen">
        <p>Your orders are safe. Reloading usually fixes it.</p>
        <Button onClick={() => location.reload()}>Reload</Button>
      </Empty>
    </main>
  );
}

const BOSSES = ['manager', 'admin'];

const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <Crash />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/welcome', element: <Landing /> },
      { path: '/wall/:canteenId', element: <Wall /> },
      { path: '/join', element: <Join /> },
      { path: '/reset', element: <Reset /> },
      {
        element: <Guest />,
        children: [
          { path: '/login', element: <Login /> },
          { path: '/register', element: <Register /> },
          { path: '/forgot', element: <Forgot /> },
        ],
      },
      {
        element: <Guard roles={['customer']} shell={StudentShell} />,
        children: [
          { path: '/menu', element: <Menu /> },
          { path: '/menu/:canteenId', element: <Menu /> },
          { path: '/plate', element: <Plate /> },
          { path: '/orders', element: <Orders /> },
          { path: '/orders/:orderId', element: <Order /> },
          { path: '/me', element: <Me /> },
          { path: '/plan', element: <Plan /> },
        ],
      },
      {
        element: <Guard roles={['customer']} shell={BareShell} />,
        children: [{ path: '/counter/:canteenId', element: <Counter /> }],
      },
      {
        element: <Guard roles={['crew', ...BOSSES]} shell={StaffShell} />,
        children: [
          { path: '/kitchen', element: <Kitchen /> },
          { path: '/kitchen/stock', element: <Stock /> },
          { path: '/account', element: <Account /> },
        ],
      },
      {
        element: <Guard roles={BOSSES} shell={StaffShell} />,
        children: [
          { path: '/manage/sales', element: <Sales /> },
          { path: '/manage/growth', element: <Growth /> },
          { path: '/manage/menu', element: <ManageMenu /> },
          { path: '/manage/canteen', element: <Canteen /> },
          { path: '/manage/people', element: <People /> },
        ],
      },
      { path: '*', element: <Lost /> },
    ],
  },
]);

/** Catches anything the router can't, so a bug never leaves a blank white page. */
class SafetyNet extends Component {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="page">
        <Empty top title="Something broke">
          <Button onClick={() => location.reload()}>Reload</Button>
        </Empty>
      </main>
    );
  }
}

export function App() {
  return (
    <SafetyNet>
      <ConfigProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ConfigProvider>
    </SafetyNet>
  );
}
