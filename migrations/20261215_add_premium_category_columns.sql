-- Add Premium Category column to Sauda Check Point, Purchase Detail, and Payment Details tables
ALTER TABLE IF EXISTS sauda_check_point_details ADD COLUMN IF NOT EXISTS premium_category TEXT DEFAULT '';
ALTER TABLE IF EXISTS purchase_detail_master ADD COLUMN IF NOT EXISTS premium_category TEXT DEFAULT '';
ALTER TABLE IF EXISTS payment_details ADD COLUMN IF NOT EXISTS premium_category TEXT DEFAULT '';
