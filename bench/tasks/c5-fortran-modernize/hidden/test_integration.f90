program test_integration
  use iso_fortran_env, only: real64
  use integration, only: trapz, cumtrapz
  implicit none
  real(real64), parameter :: pi = acos(-1.0_real64)
  real(real64) :: s, xs(1001), ys(1001)
  real(real64), allocatable :: c(:)
  integer :: ier, i, failures

  failures = 0

  call trapz([0.0_real64, 1.0_real64, 3.0_real64, 4.0_real64], [0.0_real64, 2.0_real64, 2.0_real64, 6.0_real64], s, ier)
  if (ier /= 0 .or. abs(s - 9.0_real64) > 1.0e-12_real64) then
    print *, 'uneven steps: got', s, ier
    failures = failures + 1
  end if

  call trapz([1.0_real64], [5.0_real64], s, ier)
  if (ier /= 1 .or. s /= 0.0_real64) then
    print *, 'one point: got', s, ier
    failures = failures + 1
  end if

  call trapz([0.0_real64, 2.0_real64, 2.0_real64], [1.0_real64, 1.0_real64, 1.0_real64], s, ier)
  if (ier /= 2 .or. s /= 0.0_real64) then
    print *, 'not ascending: got', s, ier
    failures = failures + 1
  end if

  call trapz([0.0_real64, 1.0_real64], [1.0_real64, 1.0_real64, 1.0_real64], s, ier)
  if (ier /= 3 .or. s /= 0.0_real64) then
    print *, 'sizes differ: got', s, ier
    failures = failures + 1
  end if

  do i = 1, 1001
    xs(i) = pi * real(i - 1, real64) / 1000.0_real64
    ys(i) = sin(xs(i))
  end do
  call trapz(xs, ys, s, ier)
  if (ier /= 0 .or. abs(s - 2.0_real64) > 1.0e-5_real64) then
    print *, 'sin over [0, pi]: got', s, ier
    failures = failures + 1
  end if

  c = cumtrapz([0.0_real64, 1.0_real64, 3.0_real64, 4.0_real64], [0.0_real64, 2.0_real64, 2.0_real64, 6.0_real64])
  if (size(c) /= 4) then
    print *, 'cumtrapz size: got', size(c)
    failures = failures + 1
  else if (maxval(abs(c - [0.0_real64, 1.0_real64, 5.0_real64, 9.0_real64])) > 1.0e-12_real64) then
    print *, 'cumtrapz: got', c
    failures = failures + 1
  end if

  if (failures > 0) error stop 1
  print *, 'all hidden tests passed'
end program test_integration
