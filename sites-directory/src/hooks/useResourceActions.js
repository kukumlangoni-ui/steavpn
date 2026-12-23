import { useNavigate } from 'react-router-dom';
import { getResourceDetailPath } from '../utils/routeHelpers.js';

export function useResourceActions() {
  const navigate = useNavigate();

  const openResourceDetail = (resource) => {
    if (!resource) return;
    navigate(getResourceDetailPath(resource), { state: { website: resource } });
  };

  return { openResourceDetail };
}
