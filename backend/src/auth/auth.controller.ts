import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AccountsService } from '../accounts/accounts.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { AuthService } from './auth.service';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly accounts: AccountsService,
    private readonly auth: AuthService,
  ) {}

  @Post('register')
  @ApiOperation({ summary: 'Register a CUSTOMER account and EGP wallet' })
  @ApiCreatedResponse({ description: 'Account and wallet created.' })
  @ApiBadRequestResponse({ description: 'Invalid registration details.' })
  @ApiConflictResponse({ description: 'Email is already registered.' })
  register(@Body() input: RegisterDto) {
    return this.accounts.registerCustomer(input);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Login and receive a one-hour JWT access token' })
  @ApiOkResponse({ description: 'JWT access token and public user details.' })
  @ApiBadRequestResponse({ description: 'Invalid login request.' })
  @ApiUnauthorizedResponse({ description: 'Invalid email or password.' })
  login(@Body() input: LoginDto) {
    return this.auth.login(input.email, input.password);
  }
}
