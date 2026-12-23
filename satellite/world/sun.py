"""Solar position from date, UTC time and place (NOAA solar calculator equations)."""
from datetime import datetime, timedelta, timezone
from math import asin, atan2, cos, degrees, radians, sin, tan


def sun_at(utc, lat, lon):
    """Elevation above the horizon and azimuth clockwise from north, degrees; no refraction."""
    jd = utc.timestamp() / 86400 + 2440587.5
    t = (jd - 2451545) / 36525
    l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360
    m = radians(357.52911 + t * (35999.05029 - 0.0001537 * t))
    e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t)
    c = sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) + sin(2 * m) * (0.019993 - 0.000101 * t) + sin(3 * m) * 0.000289
    om = radians(125.04 - 1934.136 * t)
    lam = radians(l0 + c - 0.00569 - 0.00478 * sin(om))
    eps = radians(23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * cos(om))
    dec = asin(sin(eps) * sin(lam))
    y, a = tan(eps / 2) ** 2, radians(l0)
    eot = 4 * degrees(y * sin(2 * a) - 2 * e * sin(m) + 4 * e * y * sin(m) * cos(2 * a) - 0.5 * y * y * sin(4 * a) - 1.25 * e * e * sin(2 * m))
    minutes = utc.hour * 60 + utc.minute + utc.second / 60
    ha = radians(((minutes + eot + 4 * lon) % 1440) / 4 - 180)
    p = radians(lat)
    el = asin(sin(p) * sin(dec) + cos(p) * cos(dec) * cos(ha))
    az = degrees(atan2(-sin(ha), tan(dec) * cos(p) - sin(p) * cos(ha))) % 360
    return degrees(el), az


def at_solar_time(day, hours, lon):
    """UTC instant at which the local mean solar time is `hours` on `day` (YYYY-MM-DD)."""
    return datetime.fromisoformat(day).replace(tzinfo=timezone.utc) + timedelta(hours=hours - lon / 15)
