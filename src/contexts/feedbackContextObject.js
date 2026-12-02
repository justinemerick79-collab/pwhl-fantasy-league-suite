import { createContext } from 'react';

// The context object lives in its own module so a hot reload of the provider (or of Toast/Sheet,
// which it imports) does not create a second context and orphan every consumer during development.
export const FeedbackContext = createContext(null);
