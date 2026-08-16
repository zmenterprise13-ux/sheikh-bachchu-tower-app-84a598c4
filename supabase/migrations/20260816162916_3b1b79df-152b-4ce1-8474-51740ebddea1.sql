-- Delete any zero-total bills for SP-2 to clear from dues list
DELETE FROM public.bills 
WHERE flat_id = '11dc0fad-4474-4a0b-8feb-e116411c5cfb' 
  AND total = 0;
