import React, { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const Navbar: React.FC = () => {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const close = () => setOpen(false);

  const handleLogout = () => {
    close();
    setError('');
    logout().catch((err: Error) => setError(err.message));
  };

  return (
    <>
      <nav className="navbar navbar-expand-md navbar-dark app-navbar">
        <div className="container-xl">
          <Link className="navbar-brand fw-semibold" to="/" onClick={close}>
            <i className="bi bi-easel2 me-2" aria-hidden="true" />Vision Board
          </Link>
          <button
            className="navbar-toggler"
            aria-label="Toggle menu"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <span className="navbar-toggler-icon" />
          </button>
          <div className={`collapse navbar-collapse ${open ? 'show' : ''}`}>
            <div className="navbar-nav ms-auto align-items-md-center" onClick={close}>
              {user ? (
                <>
                  <NavLink className="nav-link" to="/whiteboard">Whiteboard</NavLink>
                  <NavLink className="nav-link" to="/upload">Classify image</NavLink>
                  <span className="navbar-text px-md-3">
                    <i className="bi bi-person-circle me-1" aria-hidden="true" />{user.username}
                  </span>
                  <button className="btn btn-outline-light btn-sm" onClick={handleLogout}>Log out</button>
                </>
              ) : (
                <>
                  <NavLink className="nav-link" to="/login">Log in</NavLink>
                  <NavLink className="nav-link" to="/signup">Sign up</NavLink>
                </>
              )}
            </div>
          </div>
        </div>
      </nav>
      {error && <div className="alert alert-danger rounded-0 mb-0" role="alert">{error}</div>}
    </>
  );
};

export default Navbar;
