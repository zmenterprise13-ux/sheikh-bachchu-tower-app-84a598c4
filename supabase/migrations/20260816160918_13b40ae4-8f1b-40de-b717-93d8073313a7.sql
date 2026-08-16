-- Update guard_duplicate_payment_request to allow 0 or positive amounts
CREATE OR REPLACE FUNCTION public.guard_duplicate_payment_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  b_status text;
  b_total numeric;
  b_paid numeric;
  dup_count int;
BEGIN
  -- Only guard fresh submissions
  IF NEW.status NOT IN ('pending','reviewed') THEN
    RETURN NEW;
  END IF;

  -- Validation: Amount must be provided (0 is now allowed)
  IF NEW.amount IS NULL THEN
    RAISE EXCEPTION 'Payment amount is required';
  END IF;

  SELECT status::text, total, paid_amount
    INTO b_status, b_total, b_paid
  FROM public.bills WHERE id = NEW.bill_id;

  IF b_status IS NULL THEN
    RAISE EXCEPTION 'Bill not found';
  END IF;

  -- Block if bill is paid, but allow 0 if they just want to post a reference/note without changing balance
  IF b_status = 'paid' AND NEW.amount > 0 THEN
    RAISE EXCEPTION 'This bill is already fully paid'
      USING ERRCODE = '23505';
  END IF;

  SELECT COUNT(*) INTO dup_count
  FROM public.payment_requests
  WHERE bill_id = NEW.bill_id
    AND status IN ('pending','reviewed');

  IF dup_count > 0 THEN
    RAISE EXCEPTION 'A payment request for this bill is already in progress'
      USING ERRCODE = '23505';
  END IF;

  RETURN NEW;
END;
$function$;
