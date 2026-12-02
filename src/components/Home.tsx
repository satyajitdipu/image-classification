import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const FEATURES = [
  {
    to: '/upload',
    icon: 'bi-image',
    title: 'Classify an image',
    text: 'See what a picture shows and check whether it is safe for work. Images are analysed on your own server.',
  },
  {
    to: '/whiteboard',
    icon: 'bi-brush',
    title: 'Draw together',
    text: 'Sketch on a shared whiteboard in real time, then save it as an image or PDF.',
  },
];

const Home: React.FC = () => {
  const { user } = useAuth();
  return (
    <>
      <div className="text-center py-4 py-md-5">
        <h1 className="display-6 fw-bold">{user ? `Welcome, ${user.username}` : 'Understand images. Sketch ideas.'}</h1>
        <p className="lead text-muted">
          {user ? 'What would you like to do?' : 'Image classification and a shared whiteboard in one place.'}
        </p>
        {!user && (
          <div className="d-flex gap-2 justify-content-center">
            <Link to="/signup" className="btn btn-primary btn-lg">Create account</Link>
            <Link to="/login" className="btn btn-outline-primary btn-lg">Log in</Link>
          </div>
        )}
      </div>
      <div className="row g-4 justify-content-center">
        {FEATURES.map((f) => (
          <div className="col-md-5" key={f.to}>
            <Link to={f.to} className="card panel feature h-100 text-decoration-none">
              <div className="card-body p-4">
                <i className={`bi ${f.icon} fs-1 text-primary`} aria-hidden="true" />
                <h2 className="h5 mt-2">{f.title}</h2>
                <p className="text-muted mb-0">{f.text}</p>
              </div>
            </Link>
          </div>
        ))}
      </div>
    </>
  );
};

export default Home;
