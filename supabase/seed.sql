-- Sample data for local development and evaluation. Not part of the migrations,
-- so a production project never gets this helper.
--
-- `npx supabase db reset` runs this file. Then sign in to the app once with your
-- email and run, in the SQL editor or psql:
--
--   select public.seed_sample_jobs((select id from auth.users where email = 'you@example.com'));
--
-- It makes you a technician in a sample organisation with five jobs for today.

create or replace function public.seed_sample_jobs(p_user uuid, p_day date default current_date)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := '0000000a-0000-4000-8000-000000000001';
begin
  insert into public.orgs (id, name) values (v_org, 'Northline Installs (sample)') on conflict (id) do nothing;
  insert into public.org_members (org_id, user_id, role, display_name)
  values (v_org, p_user, 'technician', 'Sample technician') on conflict do nothing;

  delete from public.jobs where org_id = v_org and assignee_id = p_user and day = p_day;

  insert into public.jobs (org_id, assignee_id, day, position, kind, reference, customer_name, customer_phone,
                           address_line, city, latitude, longitude, window_start, window_end, duration_minutes, items, office_notes)
  values
    (v_org, p_user, p_day, 1, 'install', 'NL-24817', 'Maya Chen', '+15125550142', '418 Juniper Ridge Dr', 'Austin, TX 78745',
     30.2049, -97.8011, '08:00', '09:00', 120, array['Wall-mounted EV charger', '40 ft conduit kit'],
     'Garage code 4471. Panel is on the left wall behind the shelving.'),
    (v_org, p_user, p_day, 2, 'drop_off', 'NL-24822', 'Jordan Ellis', '+15125550187', '1206 Cedar Bend Ln', 'Austin, TX 78758',
     30.3811, -97.7142, '10:30', '11:30', 15, array['Replacement inverter', 'Mounting bracket'],
     'Leave with front desk if Jordan is out. Signature still required.'),
    (v_org, p_user, p_day, 3, 'repair', 'NL-24830', 'Priya Natarajan', '+15125550119', '77 Lakeshore Terrace, Unit 4B', 'Austin, TX 78741',
     30.2427, -97.7298, '12:00', '13:00', 90, array['Smart thermostat (warranty swap)'],
     'Unit 4B, buzz twice. Customer reports the thermostat reboots every hour.'),
    (v_org, p_user, p_day, 4, 'install', 'NL-24836', 'Harbor Coffee Co.', '+15125550163', '2310 E Cesar Chavez St', 'Austin, TX 78702',
     30.2559, -97.7178, '14:30', '15:30', 180, array['Commercial water filtration unit', 'Pressure regulator', 'Install kit'],
     'Shop closes to the public at 3pm. Use the alley entrance.'),
    (v_org, p_user, p_day, 5, 'drop_off', 'NL-24841', 'Sam Okafor', '+15125550198', '9012 Mesa Verde Cove', 'Austin, TX 78750',
     30.4402, -97.7929, '17:30', '18:30', 15, array['Battery backup module'], '');
  return 5;
end;
$$;

revoke execute on function public.seed_sample_jobs(uuid, date) from public, anon, authenticated;
