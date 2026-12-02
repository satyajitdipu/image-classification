import React, { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import AuthForm from './components/AuthForm';
import Home from './components/Home';
import Navbar from './components/Navbar';
import { useAuth } from './context/AuthContext';

const Whiteboard = lazy(() => import('./components/Whiteboard'));
const ImageClassifier = lazy(() => import('./components/ImageClassifier'));

const Loading = () => (
  <div className="text-center py-5">
    <div className="spinner-border text-primary" role="status">
      <span className="visually-hidden">Loading</span>
    </div>
  </div>
);

const RequireAuth: React.FC<{ children: JSX.Element }> = ({ children }) => {
  const { user } = useAuth();
  const { pathname } = useLocation();
  return user ? children : <Navigate to="/login" state={{ from: pathname }} replace />;
};

/** Login and signup are for signed-out visitors; once signed in, go where they were headed. */
const GuestOnly: React.FC<{ children: JSX.Element }> = ({ children }) => {
  const { user } = useAuth();
  const { state } = useLocation();
  return user ? <Navigate to={state?.from ?? '/'} replace /> : children;
};

const App: React.FC = () => {
  const { loading, error, retry } = useAuth();
  if (loading) return <Loading />;
  if (error)
    return (
      <div className="container py-5 text-center">
        <p role="alert">{error}</p>
        <button className="btn btn-primary" onClick={retry}>Try again</button>
      </div>
    );
  return (
    <>
      <Navbar />
      <main className="container-xl py-4">
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<GuestOnly><AuthForm key="login" mode="login" /></GuestOnly>} />
            <Route path="/signup" element={<GuestOnly><AuthForm key="signup" mode="signup" /></GuestOnly>} />
            <Route path="/whiteboard" element={<Navigate to="/whiteboard/main" replace />} />
            <Route path="/whiteboard/:room" element={<RequireAuth><Whiteboard /></RequireAuth>} />
            <Route path="/upload" element={<RequireAuth><ImageClassifier /></RequireAuth>} />
            <Route
              path="*"
              element={
                <div className="text-center py-5">
                  <h1 className="h3">Page not found</h1>
                  <Link to="/">Go home</Link>
                </div>
              }
            />
          </Routes>
        </Suspense>
      </main>
    </>
  );
};

export default App;
