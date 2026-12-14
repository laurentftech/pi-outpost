module precision
  use, intrinsic :: iso_fortran_env, only: real64
  implicit none
  private
  public :: dp
  !> Le genre de tous les réels du projet.
  integer, parameter :: dp = real64
end module precision
