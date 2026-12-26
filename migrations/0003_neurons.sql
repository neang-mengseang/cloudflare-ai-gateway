-- Estimated Workers AI Neurons; NULL when the model or token count is unknown.
ALTER TABLE requests ADD COLUMN neurons REAL;
