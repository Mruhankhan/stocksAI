import React from 'react';
import { createRoot } from 'react-dom/client';
import CinematicApp from './CinematicApp.jsx';
import './cinematic.css';

createRoot(document.querySelector('#app')).render(<CinematicApp />);
